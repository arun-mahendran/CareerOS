import os
from types import SimpleNamespace
import pytest

os.environ["DATABASE_URL"] = "sqlite://"
os.environ["JWT_SECRET_KEY"] = "maintenance-tests-only-not-a-production-secret"

from fastapi import Depends, FastAPI, HTTPException
from fastapi.responses import JSONResponse
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, event
from sqlalchemy.orm import Session
from sqlalchemy.pool import StaticPool

from app.core.security import require_admin, create_access_token
from app.core.database import get_db
from app.core.security import get_current_user
from app.models import PlatformSettings, User
from app.models.user import Role
from app.main import enforce_maintenance_mode
from app.routers.notifications import router as notifications_router
from app.services import notification_service
from app.services import activity_reminders
from app.services import maintenance_service
from app.routers import AdminUser
from app import main


class FakeSession:
    def __enter__(self):
        return self

    def __exit__(self, *_):
        return None


def client_for(monkeypatch, *, enabled: bool):
    settings = SimpleNamespace(
        maintenance_enabled=enabled,
        maintenance_message="Scheduled maintenance",
        maintenance_return_at=None,
        support_email="support@example.test",
    )
    monkeypatch.setattr(main, "SessionLocal", FakeSession)
    monkeypatch.setattr(main, "get_platform_settings", lambda _db: settings)

    app = FastAPI()
    app.middleware("http")(enforce_maintenance_mode)

    @app.get("/api/v1/profile")
    def protected_profile():
        return {"ok": True}

    @app.get("/api/v1/unrelated-503")
    def unrelated_failure():
        return JSONResponse(status_code=503, content={"error": {"status": 503, "message": "Unavailable", "code": "SERVICE_UNAVAILABLE"}})

    @app.get("/api/v1/system/maintenance")
    def status():
        return {"enabled": enabled}

    @app.get("/api/v1/admin/maintenance-test")
    def admin_probe(_: AdminUser):
        return {"ok": True}

    return app, TestClient(app)


def test_maintenance_blocks_protected_requests_with_identifiable_503(monkeypatch):
    _, client = client_for(monkeypatch, enabled=True)

    response = client.get("/api/v1/profile")

    assert response.status_code == 503
    assert response.json()["error"]["code"] == "MAINTENANCE_MODE"
    assert response.json()["error"]["details"]["enabled"] is True
    assert response.json()["error"]["details"]["rejected_before_handler"] is True


def test_maintenance_middleware_reuses_its_database_session_for_the_route(monkeypatch):
    settings = SimpleNamespace(
        maintenance_enabled=False,
        maintenance_message="Scheduled maintenance",
        maintenance_return_at=None,
        support_email="support@example.test",
    )
    sessions = []

    def new_session():
        session = FakeSession()
        sessions.append(session)
        return session

    monkeypatch.setattr(main, "SessionLocal", new_session)
    monkeypatch.setattr(main, "get_platform_settings", lambda _db: settings)
    app = FastAPI()
    app.middleware("http")(enforce_maintenance_mode)

    @app.get("/api/v1/profile")
    def protected_profile(db: Session = Depends(get_db)):
        return {"reused": db is sessions[0]}

    response = TestClient(app).get("/api/v1/profile")

    assert response.status_code == 200
    assert response.json() == {"reused": True}
    assert len(sessions) == 1


def test_platform_settings_is_selected_once_within_a_protected_request():
    engine = create_engine("sqlite://", poolclass=StaticPool, connect_args={"check_same_thread": False})
    PlatformSettings.__table__.create(engine)
    statements = []
    listener = lambda _conn, _cursor, statement, _params, _context, _many: statements.append(statement.lower())
    with Session(engine, expire_on_commit=False) as db:
        db.add(PlatformSettings(id="global", maintenance_enabled=False))
        db.commit()
        db.expunge_all()
        event.listen(engine, "before_cursor_execute", listener)
        settings = maintenance_service.get_platform_settings(db)
        maintenance_service.require_auth_allowed(db, Role.CANDIDATE)
        selects = [sql for sql in statements if "from platform_settings" in sql]
        assert settings.maintenance_enabled is False
        assert len(selects) == 1
        event.remove(engine, "before_cursor_execute", listener)
    engine.dispose()


def test_status_endpoint_stays_available_and_unrelated_503_is_not_rewritten(monkeypatch):
    _, client = client_for(monkeypatch, enabled=True)
    status = client.get("/api/v1/system/maintenance")
    assert status.status_code == 200
    assert status.json() == {"enabled": True}

    _, active_client = client_for(monkeypatch, enabled=False)
    unrelated = active_client.get("/api/v1/unrelated-503")
    assert unrelated.status_code == 503
    assert unrelated.json()["error"]["code"] == "SERVICE_UNAVAILABLE"


def test_admin_prefix_remains_available_but_keeps_admin_authorization(monkeypatch):
    app, client = client_for(monkeypatch, enabled=True)

    denied = client.get("/api/v1/admin/maintenance-test")
    assert denied.status_code == 401

    app.dependency_overrides[require_admin] = lambda: SimpleNamespace(id="admin")
    authorized = client.get("/api/v1/admin/maintenance-test")
    assert authorized.status_code == 200
    assert authorized.json() == {"ok": True}


@pytest.mark.parametrize("refresh", [False, True])
def test_unread_count_requires_auth_and_allows_admin_only_during_maintenance(monkeypatch, refresh):
    engine = create_engine("sqlite://", poolclass=StaticPool, connect_args={"check_same_thread": False})
    User.__table__.create(engine)
    db = Session(engine, expire_on_commit=False)
    admin = User(email="admin@example.test", password_hash="test", role=Role.ADMIN)
    candidate = User(email="candidate@example.test", password_hash="test", role=Role.CANDIDATE)
    db.add_all([admin, candidate])
    db.flush()
    settings = SimpleNamespace(
        maintenance_enabled=False,
        maintenance_message="Scheduled maintenance",
        maintenance_return_at=None,
        support_email="support@example.test",
    )
    monkeypatch.setattr(main, "SessionLocal", FakeSession)
    monkeypatch.setattr(main, "get_platform_settings", lambda _db: settings)
    monkeypatch.setattr(maintenance_service, "get_platform_settings", lambda _db: settings)
    monkeypatch.setattr(notification_service, "unread_count", lambda _db, _user_id: 3)
    generated = []
    monkeypatch.setattr(activity_reminders, "generate", lambda _db, user_id, _zone: generated.append(user_id))

    app = FastAPI()
    app.add_exception_handler(HTTPException, main.http_error)
    app.middleware("http")(enforce_maintenance_mode)
    app.include_router(notifications_router, prefix="/api/v1")
    app.dependency_overrides[get_db] = lambda: db
    client = TestClient(app)
    def count(headers=None):
        if refresh:
            return client.post("/api/v1/notifications/refresh-unread-count", json={}, headers=headers)
        return client.get("/api/v1/notifications/unread-count", headers=headers)
    admin_headers = {"Authorization": f"Bearer {create_access_token(admin.id, Role.ADMIN.value, admin.token_version)}"}
    candidate_headers = {"Authorization": f"Bearer {create_access_token(candidate.id, Role.CANDIDATE.value, candidate.token_version)}"}

    assert count(admin_headers).json() == {"count": 3}
    assert count(candidate_headers).json() == {"count": 3}

    settings.maintenance_enabled = True
    assert count(admin_headers).json() == {"count": 3}
    assert client.put("/api/v1/notifications/read-all", headers=admin_headers).status_code == 503

    before_blocked = len(generated)
    blocked = count(candidate_headers)
    assert blocked.status_code == 503
    assert blocked.json()["error"]["code"] == "MAINTENANCE_MODE"

    # A forged administrator role claim cannot elevate a candidate whose database role is unchanged.
    spoofed_admin_headers = {"Authorization": f"Bearer {create_access_token(candidate.id, Role.ADMIN.value, candidate.token_version)}"}
    spoofed = count(spoofed_admin_headers)
    assert spoofed.status_code == 503
    assert spoofed.json()["error"]["code"] == "MAINTENANCE_MODE"
    assert len(generated) == before_blocked

    settings.maintenance_enabled = False
    assert count(admin_headers).json() == {"count": 3}
    assert count(candidate_headers).json() == {"count": 3}
    before_unauthorized = len(generated)
    assert count().status_code == 401
    assert len(generated) == before_unauthorized
    assert len(generated) == (5 if refresh else 0)
    db.close()
    engine.dispose()
