"""Admin payment reporting tests use an isolated SQLite database."""
import os
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace

os.environ["DATABASE_URL"] = "sqlite://"
os.environ["JWT_SECRET_KEY"] = "admin-payment-tests-only-not-a-production-secret"

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, event
from sqlalchemy.orm import Session
from sqlalchemy.pool import StaticPool

from app.core.database import Base, get_db
from app.core.security import get_current_user
from app.models import PaymentRefund, PaymentTransaction, Profile, Subscription, User
from app.models.user import Role
from app.routers.admin import router as admin_router

TABLES = (
    User.__table__,
    Profile.__table__,
    Subscription.__table__,
    PaymentTransaction.__table__,
    PaymentRefund.__table__,
)


@pytest.fixture
def ctx():
    engine = create_engine("sqlite://", poolclass=StaticPool, connect_args={"check_same_thread": False})

    @event.listens_for(engine, "connect")
    def enable_foreign_keys(connection, _):
        cursor = connection.cursor()
        cursor.execute("PRAGMA foreign_keys=ON")
        cursor.close()

    Base.metadata.create_all(engine, tables=TABLES)
    with Session(engine, expire_on_commit=False) as db:
        admin = User(email="admin@example.com", password_hash="test-hash", role=Role.ADMIN)
        candidate = User(email="customer@example.com", password_hash="test-hash")
        db.add_all([admin, candidate])
        db.flush()
        db.add(
            Profile(
                user_id=candidate.id,
                full_name="Payment Customer",
                target_role="Engineer",
            )
        )
        db.add(
            Subscription(
                user_id=candidate.id,
                plan="PREMIUM",
                status="ACTIVE",
                current_period_end=datetime.now(timezone.utc) + timedelta(days=14),
                free_analyses_total=3,
                free_analyses_used=0,
                free_analyses_reserved=0,
            )
        )
        now = datetime.now(timezone.utc)
        live = PaymentTransaction(
            user_id=candidate.id,
            plan="PREMIUM",
            amount_paise=9900,
            currency="INR",
            mode="LIVE",
            provider="razorpay",
            provider_order_id="order_live",
            provider_payment_id="pay_live",
            idempotency_key="live-key",
            status="SUCCEEDED",
            created_at=now,
            captured_at=now,
        )
        test = PaymentTransaction(
            user_id=candidate.id,
            plan="PREMIUM",
            amount_paise=9900,
            currency="INR",
            mode="TEST",
            provider="razorpay",
            provider_order_id="order_test",
            provider_payment_id="pay_test",
            idempotency_key="test-key",
            status="SUCCEEDED",
            created_at=now - timedelta(days=1),
            captured_at=now - timedelta(days=1),
        )
        failed = PaymentTransaction(
            user_id=candidate.id,
            plan="PREMIUM",
            amount_paise=5000,
            currency="INR",
            mode="LIVE",
            provider="razorpay",
            idempotency_key="failed-key",
            status="FAILED",
            created_at=now,
        )
        pending = PaymentTransaction(
            user_id=candidate.id,
            plan="PREMIUM",
            amount_paise=5000,
            currency="INR",
            mode="TEST",
            provider="razorpay",
            idempotency_key="pending-key",
            status="PENDING",
            created_at=now,
        )
        unclassified = PaymentTransaction(
            user_id=candidate.id,
            plan="PREMIUM",
            amount_paise=8000,
            currency="INR",
            provider="razorpay",
            idempotency_key="legacy-key",
            status="SUCCEEDED",
            created_at=now,
        )
        db.add_all([live, test, failed, pending, unclassified])
        db.flush()
        db.add(
            PaymentRefund(
                payment_transaction_id=test.id,
                provider_refund_id="rfnd_test",
                amount_paise=3000,
                currency="INR",
                status="processed",
                refunded_at=now,
            )
        )
        db.commit()

        app = FastAPI()
        app.include_router(admin_router, prefix="/api/v1")
        app.dependency_overrides[get_db] = lambda: db
        app.dependency_overrides[get_current_user] = lambda: admin
        with TestClient(app) as client:
            yield SimpleNamespace(
                app=app,
                client=client,
                db=db,
                admin=admin,
                candidate=candidate,
                live=live,
                test=test,
            )
    engine.dispose()


def test_admin_payment_summary_keeps_test_and_legacy_revenue_separate(ctx):
    response = ctx.client.get("/api/v1/admin/payments")

    assert response.status_code == 200
    data = response.json()
    assert data["summary"]["LIVE"] == {
        "paid_paise": 9900,
        "successful_count": 1,
        "failed_pending_count": 1,
        "refunds_paise": 0,
        "net_revenue_paise": 9900,
    }
    assert data["summary"]["TEST"] == {
        "paid_paise": 9900,
        "successful_count": 1,
        "failed_pending_count": 1,
        "refunds_paise": 3000,
        "net_revenue_paise": 6900,
    }
    assert data["summary"]["UNCLASSIFIED"]["paid_paise"] == 8000
    assert data["summary"]["LIVE"]["paid_paise"] != (
        data["summary"]["TEST"]["paid_paise"] + data["summary"]["UNCLASSIFIED"]["paid_paise"]
    )
    test_record = next(
        record
        for record in data["payments"]
        if record["mode"] == "TEST" and record["status"] == "SUCCEEDED"
    )
    assert test_record["customer_name"] == "Payment Customer"
    assert test_record["customer_email"] == "customer@example.com"
    assert test_record["razorpay_order_id"] == "order_test"
    assert test_record["razorpay_payment_id"] == "pay_test"
    assert test_record["premium_access"]["active"] is True
    assert test_record["refunded_amount_paise"] == 3000


def test_admin_payment_filters_and_pagination_are_server_side(ctx):
    filtered = ctx.client.get(
        "/api/v1/admin/payments",
        params={"mode": "TEST", "status": "SUCCEEDED", "limit": 1},
    )
    assert filtered.status_code == 200
    assert filtered.json()["total"] == 1
    assert len(filtered.json()["payments"]) == 1
    assert filtered.json()["payments"][0]["mode"] == "TEST"

    out_of_range = ctx.client.get(
        "/api/v1/admin/payments",
        params={"start": "2020-01-01", "end": "2020-01-02"},
    )
    assert out_of_range.status_code == 200
    assert out_of_range.json()["payments"] == []

    invalid_range = ctx.client.get(
        "/api/v1/admin/payments",
        params={"start": "2026-02-02", "end": "2026-02-01"},
    )
    assert invalid_range.status_code == 422


def test_candidate_cannot_access_admin_payment_records(ctx):
    ctx.app.dependency_overrides[get_current_user] = lambda: ctx.candidate

    response = ctx.client.get("/api/v1/admin/payments")

    assert response.status_code == 403


def test_empty_payment_history_returns_empty_records_and_zero_totals(ctx):
    ctx.db.query(PaymentTransaction).delete(synchronize_session=False)
    ctx.db.commit()

    response = ctx.client.get("/api/v1/admin/payments")

    assert response.status_code == 200
    data = response.json()
    assert data["payments"] == []
    assert data["total"] == 0
    assert all(
        totals == {
            "paid_paise": 0,
            "successful_count": 0,
            "failed_pending_count": 0,
            "refunds_paise": 0,
            "net_revenue_paise": 0,
        }
        for totals in data["summary"].values()
    )
