"""Subscription credits and payment tests using an isolated SQLite database."""
import hashlib
import hmac
import json
import os
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace
from uuid import uuid4

os.environ["DATABASE_URL"] = "sqlite://"
os.environ["JWT_SECRET_KEY"] = "subscription-tests-only-not-a-production-secret"

import pytest
from fastapi import FastAPI, HTTPException
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, event, select
from sqlalchemy.orm import Session

from app.core.database import Base, get_db
from app.core.security import get_current_user
from app.core.config import Settings
from app.models import (
    Notification,
    PaymentRefund,
    PaymentTransaction,
    Profile,
    ResumeAnalysisUsage,
    ResumeDocument,
    Subscription,
    User,
)
from app.routers import ai
from app.routers import resumes as resumes_router
from app.routers import skills as skills_router
from app.routers import subscription as subscription_router
from app.services import analysis_usage_service, auth_service
from app.services.subscription_service import PREMIUM_PRICE_PAISE, plan_payload, status_payload

TABLES = (
    User.__table__,
    Profile.__table__,
    Notification.__table__,
    Subscription.__table__,
    ResumeDocument.__table__,
    ResumeAnalysisUsage.__table__,
    PaymentTransaction.__table__,
    PaymentRefund.__table__,
)


@pytest.fixture
def ctx(tmp_path):
    engine = create_engine(
        f"sqlite:///{tmp_path / 'subscriptions.sqlite'}",
        connect_args={"check_same_thread": False, "timeout": 20},
    )

    @event.listens_for(engine, "connect")
    def enable_foreign_keys(connection, _):
        cursor = connection.cursor()
        cursor.execute("PRAGMA foreign_keys=ON")
        cursor.close()

    Base.metadata.create_all(engine, tables=TABLES)
    with Session(engine, expire_on_commit=False) as db:
        user, resume = create_account(db)
        app = FastAPI()
        app.include_router(ai.router, prefix="/api/v1")
        app.include_router(resumes_router.router, prefix="/api/v1")
        app.include_router(skills_router.router, prefix="/api/v1")
        app.include_router(subscription_router.router, prefix="/api/v1")

        def db_dependency():
            with Session(engine, expire_on_commit=False) as request_db:
                yield request_db

        app.dependency_overrides[get_db] = db_dependency
        current_user = SimpleNamespace(id=user.id)
        app.dependency_overrides[get_current_user] = lambda: current_user
        with TestClient(app) as client:
            yield SimpleNamespace(
                app=app,
                client=client,
                current_user=current_user,
                db=db,
                engine=engine,
                resume=resume,
                user=user,
            )
    engine.dispose()


def create_account(db, email="candidate@example.com"):
    user = User(email=email, password_hash="test-hash")
    db.add(user)
    db.flush()
    resume = ResumeDocument(
        user_id=user.id,
        title="Backend Engineer Resume",
        data={"summary": "Saved resume summary", "skills": []},
    )
    db.add_all([
        resume,
        Subscription(user_id=user.id, free_analyses_total=3, free_analyses_used=0, free_analyses_reserved=0),
    ])
    db.commit()
    db.refresh(resume)
    return user, resume


def analysis_body(resume_id, request_id=None):
    return {
        "resume_id": resume_id,
        "request_id": request_id or str(uuid4()),
        "resume": {"summary": "Client-supplied content must not replace the saved resume."},
        "role": "Backend Engineer",
    }


def test_new_candidate_receives_configured_free_credits(ctx, monkeypatch):
    monkeypatch.setattr(
        auth_service,
        "get_settings",
        lambda: SimpleNamespace(FREE_RESUME_ANALYSIS_CREDITS=3),
    )
    created = auth_service._new_candidate(ctx.db, "new@example.com", "New Candidate", "hash")
    ctx.db.commit()
    subscription = ctx.db.scalar(select(Subscription).where(Subscription.user_id == created.id))
    assert subscription is not None
    assert subscription.free_analyses_total == 3
    assert subscription.free_analyses_used == 0


def test_existing_user_without_subscription_gets_persistent_free_usage(ctx):
    subscription = ctx.db.scalar(select(Subscription).where(Subscription.user_id == ctx.user.id))
    assert subscription is not None
    ctx.db.delete(subscription)
    ctx.db.commit()

    response = ctx.client.get("/api/v1/subscription/status")

    assert response.status_code == 200
    assert response.json()["plan"] == "FREE"
    assert response.json()["total_free_credits"] == 3
    assert response.json()["used_free_credits"] == 0
    assert response.json()["remaining_free_credits"] == 3
    assert response.json()["analysis_allowed"] is True
    assert ctx.db.scalar(select(Subscription).where(Subscription.user_id == ctx.user.id)) is not None


def test_three_successful_analyses_are_allowed_and_fourth_is_blocked(ctx, monkeypatch):
    monkeypatch.setattr(ai, "_build_resume_report", lambda _: {"ok": True, "score": 81, "suggestions": []})
    for _ in range(3):
        response = ctx.client.post(
            "/api/v1/ai/resume/analyze",
            json=analysis_body(ctx.resume.id),
        )
        assert response.status_code == 200
        assert response.json()["ok"] is True
        assert response.json()["credit_consumed"] is True

    blocked = ctx.client.post(
        "/api/v1/ai/resume/analyze",
        json=analysis_body(ctx.resume.id),
    )
    assert blocked.status_code == 402
    status_result = ctx.client.get("/api/v1/subscription/status").json()
    assert status_result["used_free_credits"] == 3
    assert status_result["remaining_free_credits"] == 0
    assert status_result["upgrade_required"] is True


def test_failed_analysis_releases_reservation_and_does_not_consume_credit(ctx, monkeypatch):
    monkeypatch.setattr(ai, "_build_resume_report", lambda _: {"ok": False, "error": "AI unavailable"})
    failed = ctx.client.post(
        "/api/v1/ai/resume/analyze",
        json=analysis_body(ctx.resume.id),
    )
    assert failed.status_code == 200
    assert failed.json()["ok"] is False
    status_result = ctx.client.get("/api/v1/subscription/status").json()
    assert status_result["used_free_credits"] == 0
    assert status_result["reserved_free_credits"] == 0
    assert status_result["remaining_free_credits"] == 3


def test_stale_analysis_reservation_is_released(ctx):
    subscription = ctx.db.scalar(select(Subscription).where(Subscription.user_id == ctx.user.id))
    subscription.free_analyses_reserved = 1
    usage = ResumeAnalysisUsage(
        user_id=ctx.user.id,
        resume_id=ctx.resume.id,
        request_id=str(uuid4()),
        status="PENDING",
        credit_reserved=True,
        credit_consumed=False,
        created_at=datetime.now(timezone.utc) - timedelta(minutes=6),
    )
    ctx.db.add(usage)
    ctx.db.commit()

    status_result = ctx.client.get("/api/v1/subscription/status").json()
    ctx.db.expire_all()
    assert status_result["remaining_free_credits"] == 3
    assert status_result["reserved_free_credits"] == 0
    assert ctx.db.get(ResumeAnalysisUsage, usage.id).status == "FAILED"


def test_saved_analysis_reopens_without_consuming_credit_and_is_owner_scoped(ctx, monkeypatch):
    seen = []

    def analyze(body):
        seen.append(body.resume)
        return {"ok": True, "score": 77, "suggestions": []}

    monkeypatch.setattr(ai, "_build_resume_report", analyze)
    payload = analysis_body(ctx.resume.id, request_id=str(uuid4()))
    created = ctx.client.post(
        "/api/v1/ai/resume/analyze",
        json=payload,
    ).json()
    replayed = ctx.client.post("/api/v1/ai/resume/analyze", json=payload)
    assert replayed.status_code == 200
    assert replayed.json()["analysis_id"] == created["analysis_id"]
    reopened = ctx.client.get(f"/api/v1/ai/resume/{ctx.resume.id}/analysis/latest")
    assert reopened.status_code == 200
    assert reopened.json()["analysis"]["analysis_id"] == created["analysis_id"]
    assert seen == [{"summary": "Saved resume summary", "skills": []}]
    assert ctx.client.get(f"/api/v1/ai/resume/analysis/{created['analysis_id']}").status_code == 200
    assert ctx.client.get("/api/v1/subscription/status").json()["used_free_credits"] == 1

    other, other_resume = create_account(ctx.db, email="other@example.com")
    ctx.current_user.id = other.id
    assert ctx.client.get(f"/api/v1/ai/resume/{ctx.resume.id}/analysis/latest").status_code == 404
    assert ctx.client.get(f"/api/v1/ai/resume/analysis/{created['analysis_id']}").status_code == 404
    assert other_resume.id != ctx.resume.id


def test_premium_and_expired_subscription_access(ctx, monkeypatch):
    monkeypatch.setattr(ai, "_build_resume_report", lambda _: {"ok": True, "score": 90, "suggestions": []})
    subscription = ctx.db.scalar(select(Subscription).where(Subscription.user_id == ctx.user.id))
    subscription.plan = "PREMIUM"
    subscription.status = "ACTIVE"
    subscription.current_period_end = datetime.now(timezone.utc) + timedelta(days=10)
    ctx.db.commit()

    for _ in range(4):
        response = ctx.client.post(
            "/api/v1/ai/resume/analyze",
            json=analysis_body(ctx.resume.id),
        )
        assert response.status_code == 200
    result = ctx.client.get("/api/v1/subscription/status").json()
    assert result["plan"] == "PREMIUM"
    assert result["used_free_credits"] == 0

    subscription.current_period_end = datetime.now(timezone.utc) - timedelta(days=1)
    ctx.db.commit()
    expired = ctx.client.get("/api/v1/subscription/status").json()
    assert expired["plan"] == "FREE"
    assert expired["subscription_status"] == "EXPIRED"
    assert expired["analysis_allowed"] is True
    assert expired["remaining_free_credits"] == 3


def test_cancellation_keeps_premium_until_expiry(ctx):
    subscription = ctx.db.scalar(select(Subscription).where(Subscription.user_id == ctx.user.id))
    subscription.plan = "PREMIUM"
    subscription.status = "ACTIVE"
    subscription.current_period_end = datetime.now(timezone.utc) + timedelta(days=10)
    ctx.db.commit()

    cancelled = ctx.client.post("/api/v1/subscription/cancel")
    assert cancelled.status_code == 200
    assert cancelled.json()["plan"] == "PREMIUM"
    assert cancelled.json()["subscription_status"] == "CANCELLED"
    assert cancelled.json()["analysis_allowed"] is True

    ctx.db.expire_all()
    subscription = ctx.db.scalar(select(Subscription).where(Subscription.user_id == ctx.user.id))
    subscription.current_period_end = datetime.now(timezone.utc) - timedelta(seconds=1)
    ctx.db.commit()
    expired = ctx.client.get("/api/v1/subscription/status").json()
    assert expired["plan"] == "FREE"
    assert expired["subscription_status"] == "EXPIRED"


def test_analysis_requests_cannot_set_user_or_credit_values(ctx, monkeypatch):
    monkeypatch.setattr(ai, "_build_resume_report", lambda _: {"ok": True, "score": 50, "suggestions": []})
    response = ctx.client.post(
        "/api/v1/ai/resume/analyze",
        json={
            **analysis_body(ctx.resume.id),
            "user_id": "somebody-else",
            "free_analyses_used": 0,
            "remaining_free_credits": 999999,
        },
    )
    assert response.status_code == 200
    assert ctx.client.get("/api/v1/subscription/status").json()["used_free_credits"] == 1


def test_premium_resume_intelligence_is_rejected_for_free_accounts(ctx):
    assert ctx.client.post(
        "/api/v1/ai/resume/improve",
        json={"kind": "summary", "text": "An experienced software engineering candidate."},
    ).status_code == 402
    assert ctx.client.post(
        f"/api/v1/resumes/{uuid4()}/tailor",
        json={"job_id": "job-1"},
    ).status_code == 402
    assert ctx.client.post(
        "/api/v1/skill-gaps/analyze",
        json={"target_type": "ROLE", "target_role": "Backend Engineer", "use_ai_actions": True},
    ).status_code == 402
    # Job analysis is Premium gated even when optional AI actions are disabled.
    assert ctx.client.post(
        "/api/v1/skill-gaps/analyze",
        json={"target_type": "JOB", "job_id": str(uuid4()), "use_ai_actions": False},
    ).status_code == 402


def test_expired_premium_cannot_run_job_skill_analysis(ctx):
    subscription = ctx.db.scalar(select(Subscription).where(Subscription.user_id == ctx.user.id))
    subscription.plan = "PREMIUM"
    subscription.status = "ACTIVE"
    subscription.current_period_end = datetime.now(timezone.utc) - timedelta(seconds=1)
    ctx.db.commit()

    response = ctx.client.post(
        "/api/v1/skill-gaps/analyze",
        json={"target_type": "JOB", "job_id": str(uuid4()), "use_ai_actions": False},
    )
    assert response.status_code == 402


def test_concurrent_reservations_cannot_exceed_free_allowance(ctx):
    def attempt(_):
        with Session(ctx.engine, expire_on_commit=False) as db:
            try:
                analysis_usage_service.reserve_analysis(
                    db,
                    user_id=ctx.user.id,
                    resume_id=ctx.resume.id,
                    request_id=str(uuid4()),
                )
                return "reserved"
            except HTTPException as exc:
                assert exc.status_code == 402
                return "blocked"

    with ThreadPoolExecutor(max_workers=8) as pool:
        outcomes = list(pool.map(attempt, range(8)))

    assert outcomes.count("reserved") == 3
    assert outcomes.count("blocked") == 5
    with Session(ctx.engine) as db:
        subscription = db.scalar(select(Subscription).where(Subscription.user_id == ctx.user.id))
        assert subscription.free_analyses_reserved == 3
        assert subscription.free_analyses_used == 0


def test_plan_price_is_fixed_and_free_allowance_is_configurable():
    plans = plan_payload(SimpleNamespace(FREE_RESUME_ANALYSIS_CREDITS=4))
    assert plans[0]["analysis_limit"] == 4
    assert plans[0]["features"] == [
        "4 free resume analyses",
        "Resume editing and downloads",
        "Resume version history",
        "Job discovery and company insights",
        "General skill gap analysis",
        "Learning roadmap and resources",
        "Application tracking",
        "Interview scheduling and reminders",
    ]
    assert plans[1]["price_paise"] == PREMIUM_PRICE_PAISE == 9900
    assert plans[1]["currency"] == "INR"
    assert plans[1]["features"] == [
        "Everything in Free",
        "Unlimited AI resume analysis",
        "Job-specific skill gap analysis",
        "Personalized company compatibility",
    ]


def test_checkout_fails_closed_without_provider_credentials(ctx, monkeypatch):
    monkeypatch.setattr(
        subscription_router,
        "get_settings",
        lambda: SimpleNamespace(razorpay_enabled=False),
    )
    response = ctx.client.post("/api/v1/subscription/payments/order", json={"idempotency_key": str(uuid4())})
    assert response.status_code == 503


def test_checkout_does_not_require_webhook_secret():
    settings = Settings(
        _env_file=None,
        DATABASE_URL="sqlite://",
        JWT_SECRET_KEY="subscription-tests-only-not-a-production-secret",
        RAZORPAY_KEY_ID="test-key",
        RAZORPAY_KEY_SECRET="test-secret",
    )

    assert settings.razorpay_enabled is True
    assert settings.razorpay_webhook_enabled is False


def test_order_uses_backend_price_and_is_idempotent(ctx, monkeypatch):
    settings = SimpleNamespace(
        razorpay_enabled=True,
        RAZORPAY_KEY_ID="rzp_test_id",
    )
    monkeypatch.setattr(subscription_router, "get_settings", lambda: settings)
    calls = []

    def create_order(method, path, *, payload=None):
        with Session(ctx.engine) as verification_db:
            transaction = verification_db.get(PaymentTransaction, payload["receipt"])
            assert transaction is not None
            expected_mode = "TEST" if settings.RAZORPAY_KEY_ID.startswith("rzp_test_") else "LIVE"
            assert transaction.mode == expected_mode
            assert transaction.status == "PENDING"
        calls.append((method, path, payload))
        return {"id": f"order_created_{len(calls)}"}

    monkeypatch.setattr(subscription_router, "_provider_request", create_order)
    idempotency_key = str(uuid4())
    response = ctx.client.post(
        "/api/v1/subscription/payments/order",
        json={
            "idempotency_key": idempotency_key,
            "amount_paise": 1,
            "currency": "USD",
            "user_id": str(uuid4()),
        },
    )
    assert response.status_code == 200
    assert response.json()["amount_paise"] == 9900
    assert response.json()["currency"] == "INR"
    assert response.json()["mode"] == "TEST"
    assert calls[0][2]["amount"] == 9900
    assert calls[0][2]["currency"] == "INR"
    assert ctx.db.scalar(
        select(PaymentTransaction).where(PaymentTransaction.id == response.json()["id"])
    ).user_id == ctx.user.id
    assert ctx.db.scalar(
        select(PaymentTransaction).where(PaymentTransaction.id == response.json()["id"])
    ).mode == "TEST"
    assert ctx.client.get("/api/v1/subscription/status").json()["plan"] == "FREE"
    repeated = ctx.client.post(
        "/api/v1/subscription/payments/order",
        json={"idempotency_key": idempotency_key},
    )
    assert repeated.status_code == 200
    assert len(calls) == 1
    settings.RAZORPAY_KEY_ID = "rzp_live_id"
    conflicting_mode = ctx.client.post(
        "/api/v1/subscription/payments/order",
        json={"idempotency_key": idempotency_key},
    )
    assert conflicting_mode.status_code == 409
    assert len(calls) == 1
    live_order = ctx.client.post(
        "/api/v1/subscription/payments/order",
        json={"idempotency_key": str(uuid4())},
    )
    assert live_order.status_code == 200
    assert live_order.json()["mode"] == "LIVE"
    assert ctx.db.scalar(
        select(PaymentTransaction).where(PaymentTransaction.id == live_order.json()["id"])
    ).mode == "LIVE"
    assert len(calls) == 2


def test_payment_signature_verification_and_duplicate_webhook_are_idempotent(ctx, monkeypatch):
    settings = SimpleNamespace(
        razorpay_enabled=True,
        RAZORPAY_KEY_ID="rzp_test_id",
        RAZORPAY_KEY_SECRET="test-secret",
        RAZORPAY_WEBHOOK_SECRET="webhook-secret",
        razorpay_webhook_enabled=True,
    )
    monkeypatch.setattr(subscription_router, "get_settings", lambda: settings)
    transaction = PaymentTransaction(
        user_id=ctx.user.id,
        plan="PREMIUM",
        amount_paise=9900,
        currency="INR",
        provider="razorpay",
        mode="TEST",
        provider_order_id="order_test",
        idempotency_key=str(uuid4()),
        status="PENDING",
    )
    ctx.db.add(transaction)
    ctx.db.commit()

    payment_id = "pay_test"
    message = f"order_test|{payment_id}".encode()
    signature = hmac.new(settings.RAZORPAY_KEY_SECRET.encode(), message, hashlib.sha256).hexdigest()
    monkeypatch.setattr(
        subscription_router,
        "_provider_request",
        lambda *_args, **_kwargs: {
            "status": "captured",
            "order_id": "order_test",
            "amount": 9900,
            "currency": "INR",
        },
    )
    invalid = ctx.client.post(
        "/api/v1/subscription/payments/verify",
        json={
            "transaction_id": transaction.id,
            "razorpay_order_id": "order_test",
            "razorpay_payment_id": payment_id,
            "razorpay_signature": "0" * 64,
        },
    )
    assert invalid.status_code == 400
    assert ctx.client.get("/api/v1/subscription/status").json()["plan"] == "FREE"
    verified = ctx.client.post(
        "/api/v1/subscription/payments/verify",
        json={
            "transaction_id": transaction.id,
            "razorpay_order_id": "order_test",
            "razorpay_payment_id": payment_id,
            "razorpay_signature": signature,
        },
    )
    assert verified.status_code == 200
    assert verified.json()["status"] == "SUCCEEDED"
    assert verified.json()["mode"] == "TEST"
    assert verified.json()["captured_at"] is not None
    subscription_end = ctx.client.get("/api/v1/subscription/status").json()["current_period_end"]
    assert ctx.client.get("/api/v1/subscription/status").json()["plan"] == "PREMIUM"
    repeated_verification = ctx.client.post(
        "/api/v1/subscription/payments/verify",
        json={
            "transaction_id": transaction.id,
            "razorpay_order_id": "order_test",
            "razorpay_payment_id": payment_id,
            "razorpay_signature": signature,
        },
    )
    assert repeated_verification.status_code == 200
    assert ctx.client.get("/api/v1/subscription/status").json()["current_period_end"] == subscription_end

    webhook = {
        "event": "payment.captured",
        "payload": {"payment": {"entity": {
            "id": payment_id,
            "order_id": "order_test",
            "amount": 9900,
            "currency": "INR",
            "status": "captured",
        }}},
    }
    raw_body = json.dumps(webhook, separators=(",", ":")).encode()
    webhook_signature = hmac.new(settings.RAZORPAY_WEBHOOK_SECRET.encode(), raw_body, hashlib.sha256).hexdigest()
    for _ in range(2):
        response = ctx.client.post(
            "/api/v1/subscription/webhooks/razorpay",
            content=raw_body,
            headers={
                "Content-Type": "application/json",
                "X-Razorpay-Signature": webhook_signature,
                "X-Razorpay-Event-Id": "evt_test",
            },
        )
        assert response.status_code == 200
    assert ctx.client.get("/api/v1/subscription/status").json()["current_period_end"] == subscription_end
    ctx.db.expire_all()
    assert ctx.db.scalar(select(PaymentTransaction).where(PaymentTransaction.id == transaction.id)).status == "SUCCEEDED"
    assert ctx.db.scalar(select(Subscription).where(Subscription.user_id == ctx.user.id)).plan == "PREMIUM"

    for event_name in ("refund.created", "refund.processed"):
        refund_webhook = {
            "event": event_name,
            "payload": {"refund": {"entity": {
                "id": "rfnd_test",
                "payment_id": payment_id,
                "amount": 2500,
                "currency": "INR",
                "status": "processed",
            }}},
        }
        refund_body = json.dumps(refund_webhook, separators=(",", ":")).encode()
        refund_signature = hmac.new(
            settings.RAZORPAY_WEBHOOK_SECRET.encode(),
            refund_body,
            hashlib.sha256,
        ).hexdigest()
        refund_response = ctx.client.post(
            "/api/v1/subscription/webhooks/razorpay",
            content=refund_body,
            headers={
                "Content-Type": "application/json",
                "X-Razorpay-Signature": refund_signature,
            },
        )
        assert refund_response.status_code == 200

    duplicate_refund = ctx.client.post(
        "/api/v1/subscription/webhooks/razorpay",
        content=refund_body,
        headers={
            "Content-Type": "application/json",
            "X-Razorpay-Signature": refund_signature,
        },
    )
    assert duplicate_refund.status_code == 200
    refunds = ctx.db.scalars(
        select(PaymentRefund).where(PaymentRefund.provider_refund_id == "rfnd_test")
    ).all()
    assert len(refunds) == 1
    assert refunds[0].status == "processed"
    assert refunds[0].amount_paise == 2500


@pytest.mark.parametrize(
    "reason",
    ["failed", "cancelled"],
)
def test_failed_or_cancelled_checkout_does_not_activate_premium(ctx, reason):
    transaction = PaymentTransaction(
        user_id=ctx.user.id,
        plan="PREMIUM",
        amount_paise=9900,
        currency="INR",
        provider="razorpay",
        idempotency_key=str(uuid4()),
        status="PENDING",
    )
    ctx.db.add(transaction)
    ctx.db.commit()

    response = ctx.client.post(
        "/api/v1/subscription/payments/failure",
        json={"transaction_id": transaction.id, "reason": reason},
    )

    assert response.status_code == 200
    assert response.json()["status"] == "PENDING"
    assert response.json()["failure_reason"] == f"checkout_reported_{reason}"
    assert ctx.client.get("/api/v1/subscription/status").json()["plan"] == "FREE"


def test_payment_status_is_private_to_account(ctx):
    transaction = PaymentTransaction(
        user_id=ctx.user.id,
        plan="PREMIUM",
        amount_paise=9900,
        currency="INR",
        provider="razorpay",
        idempotency_key=str(uuid4()),
        status="PENDING",
    )
    ctx.db.add(transaction)
    ctx.db.commit()
    other, _ = create_account(ctx.db, email="billing-other@example.com")
    other_subscription = ctx.db.scalar(
        select(Subscription).where(Subscription.user_id == other.id)
    )
    other_subscription.plan = "PREMIUM"
    other_subscription.status = "ACTIVE"
    other_subscription.current_period_end = datetime.now(timezone.utc) + timedelta(days=10)
    ctx.db.commit()
    assert ctx.client.get(
        "/api/v1/subscription/status",
        params={"user_id": other.id},
    ).json()["plan"] == "FREE"
    ctx.current_user.id = other.id
    assert ctx.client.get(f"/api/v1/subscription/payments/{transaction.id}").status_code == 404
