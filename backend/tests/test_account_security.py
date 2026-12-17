"""Account security tests use disposable SQLite data and never touch a configured database."""
import hashlib
import os
from types import SimpleNamespace
from urllib.parse import parse_qs, urlparse

import bcrypt
import pytest

os.environ["DATABASE_URL"] = "sqlite://"
os.environ["JWT_SECRET_KEY"] = "account-security-tests-only-not-a-production-key"

from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, event, func, select
from sqlalchemy.orm import Session
from sqlalchemy.pool import StaticPool

from app.core.database import Base, get_db
from app.core.security import create_access_token, get_current_user, hash_password, verify_password
from app.models import (
    ActivityEvent, Application, ApplicationNote, AuditLog, CalendarEvent, CareerGoal, Certification,
    Company, ConnectedAccount, Education, Experience, FollowedCompany, Interview,
    InterviewQuestion, Job, JobSource, LearningResource, Notification, OAuthLoginCode,
    PaymentRefund, PaymentTransaction, PasswordResetToken, Profile, Project, ResourceBookmark,
    Resume, Role, Roadmap, RoadmapItem, SavedJob, Skill, SkillGap, SkillGapItem,
    Subscription, User, UserSkill,
)
from app.routers.auth import router as auth_router
from app.routers.auth import _hits as auth_rate_limits
from app.routers import auth as auth_routes
from app.services import auth_service
from app.utils import utcnow


TABLES = (
    "users", "profiles", "connected_accounts", "password_reset_tokens", "oauth_login_codes",
    "payment_transactions", "payment_refunds", "audit_logs", "companies", "job_sources", "jobs", "calendar_events",
    "saved_jobs", "applications", "application_notes", "notifications", "resumes", "skills",
    "user_skills", "projects", "education", "experience", "certifications", "career_goals",
    "subscriptions", "skill_gaps", "skill_gap_items", "interviews", "interview_questions",
    "roadmaps", "roadmap_items", "learning_resources", "resource_bookmarks", "followed_companies",
    "activity_events",
)


def make_context(tmp_path):
    auth_rate_limits.clear()
    engine = create_engine(
        f"sqlite:///{tmp_path / 'account-security.sqlite'}",
        connect_args={"check_same_thread": False},
    )

    @event.listens_for(engine, "connect")
    def enable_foreign_keys(connection, _):
        cursor = connection.cursor()
        cursor.execute("PRAGMA foreign_keys=ON")
        cursor.close()

    # CalendarEvent's optional application FK points at the larger workspace
    # model; a minimal referenced table keeps this fixture isolated from its
    # PostgreSQL-only JSONB column while still enforcing the calendar FK.
    with engine.begin() as connection:
        connection.exec_driver_sql("CREATE TABLE tracked_applications (id VARCHAR(36) PRIMARY KEY)")
    Base.metadata.create_all(engine, tables=[Base.metadata.tables[name] for name in TABLES])
    db = Session(engine, expire_on_commit=False)
    user = User(email="owner@example.com", password_hash=hash_password("OldPassword1!"))
    peer = User(email="peer@example.com", password_hash=hash_password("PeerPassword1!"))
    company = Company(slug="shared-company", name="Shared Company")
    db.add_all([user, peer, company])
    db.flush()
    source = JobSource(key="shared-source", name="Shared source", kind="ATS", company_id=company.id)
    db.add(source)
    db.flush()
    job = Job(
        slug="shared-job", company_id=company.id, source_id=source.id, external_id="job-1",
        title="Engineer", location="Remote", work_mode="Remote", level="Mid",
        description="Shared listing", official_url="https://example.test/job",
        apply_url="https://example.test/apply", posted_at=utcnow(),
    )
    db.add(job)
    db.flush()
    db.add_all([
        Profile(user_id=user.id, full_name="Owner"),
        SavedJob(user_id=user.id, job_id=job.id),
        SavedJob(user_id=peer.id, job_id=job.id),
        Application(user_id=user.id, job_id=job.id, company_name="Shared Company", role_title="Engineer"),
        CalendarEvent(user_id=user.id, type="REMINDER", title="Private follow-up", starts_at=utcnow()),
        Resume(user_id=user.id, title="Private resume"),
        Notification(user_id=user.id, type="SYSTEM", title="Private notice"),
        ActivityEvent(user_id=user.id, kind="JOB_VIEWED"),
        FollowedCompany(user_id=user.id, company_id=company.id),
        PaymentTransaction(
            user_id=user.id, plan="PREMIUM", amount_paise=9900, currency="INR", provider="razorpay",
            idempotency_key="owner-payment-1", status="CAPTURED", provider_payment_id="pay_test_1",
            failure_reason="private provider diagnostic",
        ),
        AuditLog(actor_id=user.id, action="PROFILE_READ", entity="profile", entity_id=user.id, detail="private detail"),
        AuditLog(actor_id=peer.id, action="ADMIN_USER_READ", entity="user", entity_id=user.id, detail="owner private detail"),
        PasswordResetToken(user_id=user.id, token_hash=hashlib.sha256(b"reset").hexdigest(), expires_at=utcnow()),
        OAuthLoginCode(code_hash=hashlib.sha256(b"login").hexdigest(), user_id=user.id, expires_at=utcnow()),
    ])
    db.flush()
    payment = db.scalar(select(PaymentTransaction).where(PaymentTransaction.user_id == user.id))
    refund = PaymentRefund(
        payment_transaction_id=payment.id, provider_refund_id="refund_test_1", amount_paise=9900,
        currency="INR", status="PROCESSED",
    )
    db.add(refund)
    db.commit()

    app = FastAPI()
    app.include_router(auth_router, prefix="/api/v1")

    def db_override():
        return db

    app.dependency_overrides[get_db] = db_override
    app.dependency_overrides[get_current_user] = lambda: user
    return engine, db, app, user, peer, job, company, payment, refund


@pytest.mark.parametrize("legacy_hash", [False, True], ids=["versioned", "legacy-bcrypt"])
def test_password_login_and_profile_payload_support_existing_hashes(tmp_path, monkeypatch, legacy_hash):
    engine, db, app, user, *_ = make_context(tmp_path)
    password = "OldPassword1!"
    if legacy_hash:
        user.password_hash = bcrypt.hashpw(password.encode(), bcrypt.gensalt()).decode()
    monkeypatch.setattr(auth_service, "require_auth_allowed", lambda *_args: None)

    client = TestClient(app)
    signed_in = client.post("/api/v1/auth/login", json={"email": user.email, "password": password})
    assert signed_in.status_code == 200, signed_in.json()
    payload = signed_in.json()
    assert payload["user"]["id"] == user.id
    assert payload["user"]["full_name"] == "Owner"
    assert payload["user"]["password_enabled"] is True
    assert payload["user"]["authentication_providers"] == []

    profile = client.get("/api/v1/auth/me", headers={"Authorization": f"Bearer {payload['access_token']}"})
    assert profile.status_code == 200
    assert profile.json()["email"] == user.email
    engine.dispose()


def test_change_password_verifies_current_policy_and_revokes_old_sessions(tmp_path):
    engine, db, app, user, *_ = make_context(tmp_path)
    client = TestClient(app)
    old_access = create_access_token(user.id, Role.CANDIDATE.value, user.token_version)

    wrong = client.post("/api/v1/auth/change-password", json={
        "current_password": "WrongPassword1!", "new_password": "NewPassword2!",
    })
    assert wrong.status_code == 400
    policy = client.post("/api/v1/auth/change-password", json={
        "current_password": "OldPassword1!", "new_password": "lowercase!",
    })
    assert policy.status_code == 422
    assert verify_password("OldPassword1!", user.password_hash)

    success = client.post("/api/v1/auth/change-password", json={
        "current_password": "OldPassword1!", "new_password": "NewPassword2!",
    })
    assert success.status_code == 200
    assert verify_password("NewPassword2!", user.password_hash)
    assert user.token_version == 1
    assert db.scalar(select(func.count()).select_from(PasswordResetToken).where(PasswordResetToken.user_id == user.id)) == 0
    with Session(engine) as check_db:
        from fastapi.security import HTTPAuthorizationCredentials
        from fastapi import HTTPException
        import pytest
        with pytest.raises(HTTPException) as rejected:
            get_current_user(HTTPAuthorizationCredentials(scheme="Bearer", credentials=old_access), check_db)
        assert rejected.value.status_code == 401
    engine.dispose()


def test_deletion_requires_typed_confirmation_and_current_password(tmp_path):
    engine, db, app, user, *_ = make_context(tmp_path)
    client = TestClient(app)
    missing_confirmation = client.post("/api/v1/auth/delete-account", json={
        "confirmation": "delete", "current_password": "OldPassword1!",
    })
    wrong_password = client.post("/api/v1/auth/delete-account", json={
        "confirmation": "DELETE", "current_password": "wrong",
    })
    assert missing_confirmation.status_code == 422
    assert wrong_password.status_code == 400
    assert db.get(User, user.id) is not None
    engine.dispose()


def test_deletion_preserves_shared_data_and_sanitized_billing_and_revokes_reset_state(tmp_path):
    engine, db, app, user, peer, job, company, payment, refund = make_context(tmp_path)
    client = TestClient(app)
    response = client.post("/api/v1/auth/delete-account", json={
        "confirmation": "DELETE", "current_password": "OldPassword1!",
    })
    assert response.status_code == 204
    assert db.get(User, user.id) is None
    assert db.get(Job, job.id) is not None
    assert db.get(Company, company.id) is not None
    assert db.scalar(select(func.count()).select_from(SavedJob).where(SavedJob.user_id == peer.id)) == 1
    db.refresh(payment)
    db.refresh(refund)
    assert payment.user_id is None and payment.failure_reason is None
    assert refund.payment_transaction_id == payment.id
    assert db.scalar(select(func.count()).select_from(SavedJob).where(SavedJob.user_id == user.id)) == 0
    for model in (Application, CalendarEvent, Resume, Notification, ActivityEvent):
        assert db.scalar(select(func.count()).select_from(model).where(model.user_id == user.id)) == 0
    assert db.scalar(select(func.count()).select_from(PasswordResetToken).where(PasswordResetToken.user_id == user.id)) == 0
    audit = db.scalar(select(AuditLog).where(AuditLog.action == "PROFILE_READ"))
    assert audit.actor_id is None and audit.entity_id is None and audit.detail is None
    admin_audit = db.scalar(select(AuditLog).where(AuditLog.action == "ADMIN_USER_READ"))
    assert admin_audit.actor_id == peer.id and admin_audit.entity_id is None and admin_audit.detail is None
    engine.dispose()


def test_google_reauth_proof_is_owner_scoped_and_single_use(tmp_path):
    engine, db, app, user, peer, *_ = make_context(tmp_path)
    user.password_enabled = False
    db.add(ConnectedAccount(user_id=user.id, provider="google", external_id="google-owner"))
    peer.password_enabled = False
    db.add(ConnectedAccount(user_id=peer.id, provider="google", external_id="google-peer"))
    code = "valid-google-proof-test-code"
    db.add(OAuthLoginCode(
        code_hash=hashlib.sha256(code.encode()).hexdigest(), user_id=user.id,
        expires_at=utcnow().replace(year=utcnow().year + 1), purpose="google_reauth_proof",
    ))
    db.commit()
    client = TestClient(app)
    app.dependency_overrides[get_current_user] = lambda: peer
    wrong_owner = client.post("/api/v1/auth/delete-account", json={
        "confirmation": "DELETE", "google_reauth_code": code,
    })
    assert wrong_owner.status_code == 401
    assert db.get(User, user.id) is not None

    app.dependency_overrides[get_current_user] = lambda: user
    deleted = client.post("/api/v1/auth/delete-account", json={
        "confirmation": "DELETE", "google_reauth_code": code,
    })
    assert deleted.status_code == 204
    assert db.get(User, user.id) is None
    engine.dispose()


def test_google_reauth_uses_recent_linked_identity_and_issues_single_use_proof(tmp_path, monkeypatch):
    engine, db, app, user, *_ = make_context(tmp_path)
    user.password_enabled = False
    db.add(ConnectedAccount(user_id=user.id, provider="google", external_id="google-owner"))
    db.commit()
    monkeypatch.setattr(auth_routes, "get_settings", lambda: SimpleNamespace(
        google_enabled=True, GOOGLE_CLIENT_ID="test-client", GOOGLE_REDIRECT_URI="https://api.test/auth/google/callback",
        GOOGLE_CLIENT_SECRET="test-secret", FRONTEND_URL="https://careeros.test", is_production=False,
    ))
    client = TestClient(app)
    started = client.post("/api/v1/auth/google/reauth/start")
    assert started.status_code == 200
    oauth_url = started.json()["authorization_url"]
    params = parse_qs(urlparse(oauth_url).query)
    assert params["max_age"] == ["0"]
    assert params["prompt"] == ["login select_account"]

    class FakeResponse:
        def __init__(self, payload): self.payload = payload
        def raise_for_status(self): pass
        def json(self): return self.payload

    class FakeGoogleClient:
        def __enter__(self): return self
        def __exit__(self, *_): pass
        def post(self, *_args, **_kwargs): return FakeResponse({"id_token": "signed-test-token"})
        def get(self, *_args, **_kwargs): return FakeResponse({"keys": [{"kid": "test-kid"}]})

    monkeypatch.setattr(auth_routes.httpx, "Client", lambda **_kwargs: FakeGoogleClient())
    monkeypatch.setattr(auth_routes.jwt, "get_unverified_header", lambda _token: {"kid": "test-kid"})
    monkeypatch.setattr(auth_routes.jwk, "construct", lambda _key: "verified-key")
    monkeypatch.setattr(auth_routes.jwt, "decode", lambda *_args, **_kwargs: {
        "iss": "https://accounts.google.com",
        "sub": "google-owner",
        "nonce": params["nonce"][0],
        "auth_time": int(utcnow().timestamp()),
    })
    callback = client.get("/api/v1/auth/google/callback", params={"code": "oauth-code", "state": params["state"][0]}, follow_redirects=False)
    assert callback.status_code == 307
    proof = parse_qs(urlparse(callback.headers["location"]).query)["googleReauthCode"][0]
    proof_row = db.get(OAuthLoginCode, hashlib.sha256(proof.encode()).hexdigest())
    assert proof_row is not None and proof_row.purpose == "google_reauth_proof"
    assert proof_row.user_id == user.id
    assert db.get(OAuthLoginCode, hashlib.sha256(params["state"][0].encode()).hexdigest()).used_at is not None
    engine.dispose()


def test_google_signin_callback_issues_login_purpose_code(tmp_path, monkeypatch):
    engine, db, app, *_ = make_context(tmp_path)
    monkeypatch.setattr(auth_routes, "get_settings", lambda: SimpleNamespace(
        google_enabled=True, GOOGLE_CLIENT_ID="test-client", GOOGLE_REDIRECT_URI="https://api.test/auth/google/callback",
        GOOGLE_CLIENT_SECRET="test-secret", FRONTEND_URL="https://careeros.test", is_production=False,
    ))
    monkeypatch.setattr(auth_service, "get_settings", lambda: SimpleNamespace(FREE_RESUME_ANALYSIS_CREDITS=3))
    monkeypatch.setattr(auth_service, "require_auth_allowed", lambda *_args: None)

    class FakeResponse:
        def __init__(self, payload):
            self.payload = payload

        def raise_for_status(self):
            pass

        def json(self):
            return self.payload

    class FakeGoogleClient:
        def __enter__(self):
            return self

        def __exit__(self, *_args):
            pass

        def post(self, *_args, **_kwargs):
            return FakeResponse({"access_token": "mock-provider-access-token"})

        def get(self, *_args, **_kwargs):
            return FakeResponse({
                "sub": "google-login-subject",
                "email": "google-login@example.com",
                "email_verified": True,
                "name": "Google Candidate",
                "picture": None,
            })

    monkeypatch.setattr(auth_routes.httpx, "Client", lambda **_kwargs: FakeGoogleClient())
    client = TestClient(app)
    started = client.get("/api/v1/auth/google/login", follow_redirects=False)
    assert started.status_code == 307
    state = started.cookies[auth_routes.STATE_COOKIE]
    callback = client.get(
        "/api/v1/auth/google/callback",
        params={"code": "mock-oauth-authorization-code", "state": state},
        follow_redirects=False,
    )
    assert callback.status_code == 307
    callback_params = parse_qs(urlparse(callback.headers["location"]).query)
    login_code = callback_params["code"][0]
    row = db.get(OAuthLoginCode, hashlib.sha256(login_code.encode()).hexdigest())
    assert row is not None and row.purpose == "login"
    assert row.nonce is None
    user = db.get(User, row.user_id)
    assert user is not None and user.password_enabled is False
    assert any(account.provider == "google" for account in user.connected_accounts)
    engine.dispose()


def test_delete_transaction_failure_rolls_back_all_changes(tmp_path, monkeypatch):
    engine, db, app, user, _, _, _, payment, _ = make_context(tmp_path)
    client = TestClient(app)
    monkeypatch.setattr(db, "commit", lambda: (_ for _ in ()).throw(RuntimeError("simulated commit failure")))
    response = client.post("/api/v1/auth/delete-account", json={
        "confirmation": "DELETE", "current_password": "OldPassword1!",
    })
    assert response.status_code == 500
    db.expire_all()
    assert db.get(User, user.id) is not None
    assert db.get(PaymentTransaction, payment.id).user_id == user.id
    engine.dispose()
