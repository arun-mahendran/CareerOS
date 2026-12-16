"""Calendar event endpoints: owner isolation, validation and edits; isolated SQLite only."""
import os
os.environ["DATABASE_URL"] = "sqlite://"
os.environ["JWT_SECRET_KEY"] = "calendar-tests-only-not-a-production-secret"

from datetime import date
from types import SimpleNamespace
import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.ext.compiler import compiles
from sqlalchemy.orm import Session
from sqlalchemy.pool import StaticPool
from app.core.database import get_db
from app.core.security import get_current_user
from app.models import CalendarEvent, TrackedApplication
from app.routers.notifications import calendar


@compiles(JSONB, "sqlite")
def _compile_jsonb_for_sqlite(_type, _compiler, **_kw):
    return "JSON"


@pytest.fixture
def ctx():
    engine = create_engine("sqlite://", poolclass=StaticPool, connect_args={"check_same_thread": False})
    TrackedApplication.__table__.create(engine)
    CalendarEvent.__table__.create(engine)
    with Session(engine, expire_on_commit=False) as db:
        current = SimpleNamespace(id="owner")
        app = FastAPI()
        app.include_router(calendar)
        app.dependency_overrides[get_db] = lambda: db
        app.dependency_overrides[get_current_user] = lambda: current
        with TestClient(app) as client:
            yield client, current, db
    engine.dispose()


BODY = {"type": "INTERVIEW", "title": "Onsite", "starts_at": "2026-11-03T10:00:00Z", "ends_at": "2026-11-03T11:00:00Z",
        "location": "Remote"}


def test_create_and_patch_updates_same_event(ctx):
    client, _, _ = ctx
    e = client.post("/calendar/events", json=BODY).json()
    r = client.patch(f"/calendar/events/{e['id']}", json={"title": "Final round"})
    assert r.status_code == 200 and r.json()["id"] == e["id"] and r.json()["title"] == "Final round"
    assert len(client.get("/calendar/events").json()) == 1


def test_end_before_start_rejected(ctx):
    client, _, _ = ctx
    assert client.post("/calendar/events", json={**BODY, "ends_at": "2026-11-03T09:00:00Z"}).status_code == 422
    e = client.post("/calendar/events", json=BODY).json()
    assert client.patch(f"/calendar/events/{e['id']}", json={"ends_at": "2026-11-03T09:00:00Z"}).status_code == 422


def test_blank_title_and_unknown_category_rejected(ctx):
    client, _, _ = ctx
    assert client.post("/calendar/events", json={**BODY, "title": "  "}).status_code == 422
    assert client.post("/calendar/events", json={**BODY, "type": "PARTY"}).status_code == 422


def test_activity_validation_and_repeated_submission_are_safe(ctx):
    client, _, _ = ctx
    payload = {**BODY, "activity_kind": "FOLLOW_UP", "follow_up_purpose": "application_status_inquiry",
               "idempotency_key": "follow-up-once"}
    first = client.post("/calendar/events", json=payload)
    second = client.post("/calendar/events", json=payload)
    assert first.status_code == 201 and second.status_code == 201
    assert first.json()["id"] == second.json()["id"]
    assert len(client.get("/calendar/events?activity_kind=FOLLOW_UP").json()) == 1
    assert client.post("/calendar/events", json={**BODY, "meeting_url": "javascript:alert(1)"}).status_code == 422
    assert client.post("/calendar/events", json={**BODY, "activity_status": "waiting"}).status_code == 422


def test_other_user_cannot_read_edit_or_delete(ctx):
    client, current, _ = ctx
    e = client.post("/calendar/events", json=BODY).json()
    current.id = "intruder"
    assert client.get("/calendar/events").json() == []
    assert client.get(f"/calendar/events/{e['id']}").status_code == 404
    assert client.patch(f"/calendar/events/{e['id']}", json={"title": "x"}).status_code == 404
    assert client.delete(f"/calendar/events/{e['id']}").status_code == 404


def test_completing_legacy_follow_up_updates_application_and_keeps_calendar_history(ctx):
    client, _, db = ctx
    application = TrackedApplication(
        user_id="owner", job_id="job-1", company="Example Co", title="Engineer",
        status="applied", follow_up_on=date(2026, 11, 3), follow_up_done=False, history=[],
    )
    db.add(application)
    db.commit()
    payload = {
        **BODY,
        "type": "REMINDER",
        "activity_kind": "FOLLOW_UP",
        "activity_status": "scheduled",
        "application_id": application.id,
        "idempotency_key": f"legacy-follow-up:{application.id}",
    }
    event = client.post("/calendar/events", json=payload).json()

    response = client.patch(f"/calendar/events/{event['id']}", json={"activity_status": "completed"})

    assert response.status_code == 200
    assert response.json()["activity_status"] == "completed"
    assert db.get(TrackedApplication, application.id).follow_up_done is True
    assert db.get(TrackedApplication, application.id).history[-1]["text"] == "Follow-up marked as done"
    assert client.get("/calendar/events?activity_kind=FOLLOW_UP").json()[0]["activity_status"] == "completed"

    # Repeating completion is safe and does not append duplicate application history.
    client.patch(f"/calendar/events/{event['id']}", json={"activity_status": "completed"})
    assert len(db.get(TrackedApplication, application.id).history) == 1
