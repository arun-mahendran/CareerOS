import hashlib
import hmac
import json
from datetime import datetime, timezone
from typing import Literal
from uuid import UUID, uuid4

import httpx
from fastapi import APIRouter, Header, HTTPException, Request, status
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError

from app.core.config import get_settings
from app.models import PaymentRefund, PaymentTransaction, ResumeAnalysisUsage, Subscription
from app.routers import CurrentUser, DB
from app.services.subscription_service import (
    add_month,
    cleanup_expired_analysis_reservations,
    get_or_create_subscription,
    is_premium_active,
    PREMIUM_PRICE_PAISE,
    plan_payload,
    status_payload,
)

router = APIRouter(prefix="/subscription", tags=["Subscription"])
RAZORPAY_API = "https://api.razorpay.com/v1"


class CreateOrderIn(BaseModel):
    idempotency_key: UUID


class VerifyPaymentIn(BaseModel):
    transaction_id: UUID
    razorpay_order_id: str = Field(min_length=8, max_length=100, pattern=r"^[A-Za-z0-9_]+$")
    razorpay_payment_id: str = Field(min_length=8, max_length=100, pattern=r"^[A-Za-z0-9_]+$")
    razorpay_signature: str = Field(min_length=32, max_length=128, pattern=r"^[A-Fa-f0-9]+$")


class PaymentFailureIn(BaseModel):
    transaction_id: UUID
    reason: Literal["failed", "cancelled"] = "failed"


def _transaction_out(transaction: PaymentTransaction) -> dict:
    return {
        "id": transaction.id,
        "plan": transaction.plan,
        "amount_paise": transaction.amount_paise,
        "currency": transaction.currency,
        "mode": transaction.mode,
        "provider": transaction.provider,
        "provider_order_id": transaction.provider_order_id,
        "provider_payment_id": transaction.provider_payment_id,
        "status": transaction.status,
        "captured_at": transaction.captured_at,
        "failure_reason": transaction.failure_reason,
        "created_at": transaction.created_at,
        "updated_at": transaction.updated_at,
    }


def _provider_request(method: str, path: str, *, payload: dict | None = None) -> dict:
    settings = get_settings()
    try:
        response = httpx.request(
            method,
            f"{RAZORPAY_API}{path}",
            auth=(settings.RAZORPAY_KEY_ID, settings.RAZORPAY_KEY_SECRET),
            json=payload,
            timeout=15,
        )
        response.raise_for_status()
    except httpx.TimeoutException as exc:
        raise HTTPException(status.HTTP_502_BAD_GATEWAY, "Payment provider timed out. Please try again.") from exc
    except httpx.HTTPStatusError as exc:
        raise HTTPException(status.HTTP_502_BAD_GATEWAY, "Payment provider could not process the request.") from exc
    except httpx.RequestError as exc:
        raise HTTPException(status.HTTP_502_BAD_GATEWAY, "Payment provider is unavailable. Please try again.") from exc
    try:
        data = response.json()
    except json.JSONDecodeError as exc:
        raise HTTPException(status.HTTP_502_BAD_GATEWAY, "Payment provider returned an invalid response.") from exc
    if not isinstance(data, dict):
        raise HTTPException(status.HTTP_502_BAD_GATEWAY, "Payment provider returned an invalid response.")
    return data


def _razorpay_mode(key_id: str) -> str:
    if key_id.startswith("rzp_test_"):
        return "TEST"
    if key_id.startswith("rzp_live_"):
        return "LIVE"
    raise HTTPException(
        status.HTTP_503_SERVICE_UNAVAILABLE,
        "Razorpay key mode cannot be identified; configure a standard Test or Live key.",
    )


def _provider_datetime(value: object) -> datetime | None:
    if isinstance(value, int) and not isinstance(value, bool) and value > 0:
        try:
            return datetime.fromtimestamp(value, tz=timezone.utc)
        except (OverflowError, OSError, ValueError):
            return None
    return None


def _complete_payment(
    db,
    transaction: PaymentTransaction,
    *,
    payment_id: str,
    event_id: str | None = None,
    captured_at: datetime | None = None,
) -> PaymentTransaction:
    transaction = db.scalar(
        select(PaymentTransaction)
        .where(PaymentTransaction.id == transaction.id)
        .with_for_update()
        .execution_options(populate_existing=True)
    )
    if transaction is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Payment transaction not found.")
    if transaction.status == "SUCCEEDED":
        if transaction.provider_payment_id != payment_id:
            raise HTTPException(status.HTTP_409_CONFLICT, "A different payment already completed this order.")
        return transaction

    subscription = get_or_create_subscription(db, transaction.user_id, lock=True)
    if transaction.provider != "razorpay" or transaction.plan != "PREMIUM":
        raise HTTPException(status.HTTP_409_CONFLICT, "This transaction cannot activate Premium.")
    if transaction.status not in {"PENDING", "FAILED"}:
        raise HTTPException(status.HTTP_409_CONFLICT, "This payment cannot be activated.")
    now = datetime.now(timezone.utc)
    period_start = subscription.current_period_end if is_premium_active(subscription, now) else now
    subscription.plan = "PREMIUM"
    subscription.status = "ACTIVE"
    subscription.current_period_end = add_month(period_start)
    transaction.status = "SUCCEEDED"
    transaction.provider_payment_id = payment_id
    transaction.provider_event_id = event_id
    transaction.captured_at = captured_at or datetime.now(timezone.utc)
    transaction.failure_reason = None
    db.commit()
    db.refresh(transaction)
    return transaction


def _record_refund(db, entity: dict, event: str) -> bool:
    required_status = {"refund.processed": "processed", "refund.failed": "failed"}.get(event)
    refund_id = entity.get("id")
    payment_id = entity.get("payment_id")
    amount = entity.get("amount")
    currency = entity.get("currency")
    event_status = entity.get("status")
    if (
        event not in {"refund.created", "refund.processed", "refund.failed", "refund.speed_changed"}
        or not isinstance(refund_id, str)
        or not isinstance(payment_id, str)
        or type(amount) is not int
        or amount <= 0
        or not isinstance(currency, str)
        or event_status not in {"pending", "processed", "failed"}
        or (required_status is not None and event_status != required_status)
    ):
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Refund webhook payload is invalid.")

    transaction = db.scalar(
        select(PaymentTransaction)
        .where(
            PaymentTransaction.provider == "razorpay",
            PaymentTransaction.provider_payment_id == payment_id,
        )
        .with_for_update()
    )
    if transaction is None or transaction.status != "SUCCEEDED":
        return False
    if currency != transaction.currency or amount > transaction.amount_paise:
        raise HTTPException(status.HTTP_409_CONFLICT, "Refund does not match the captured payment.")

    refund = db.scalar(
        select(PaymentRefund)
        .where(PaymentRefund.provider_refund_id == refund_id)
        .with_for_update()
    )
    if refund and (
        refund.payment_transaction_id != transaction.id
        or refund.amount_paise != amount
        or refund.currency != currency
    ):
        raise HTTPException(status.HTTP_409_CONFLICT, "Refund reference does not match its stored record.")

    next_status = event_status
    current_status = refund.status if refund else None
    if current_status == "processed" or (current_status == "failed" and event_status == "pending"):
        next_status = current_status
    if next_status == "processed" and current_status != "processed":
        processed_amounts = db.scalars(
            select(PaymentRefund.amount_paise).where(
                PaymentRefund.payment_transaction_id == transaction.id,
                PaymentRefund.status == "processed",
                PaymentRefund.id != (refund.id if refund else ""),
            )
        ).all()
        if sum(processed_amounts) + amount > transaction.amount_paise:
            raise HTTPException(status.HTTP_409_CONFLICT, "Refund total exceeds the captured payment.")

    if refund is None:
        refund = PaymentRefund(
            payment_transaction_id=transaction.id,
            provider_refund_id=refund_id,
            amount_paise=amount,
            currency=currency,
            status=next_status,
        )
        db.add(refund)
    else:
        refund.status = next_status
    if next_status == "processed" and refund.refunded_at is None:
        refund.refunded_at = datetime.now(timezone.utc)
    db.commit()
    return True


@router.get("/status")
def subscription_status(user: CurrentUser, db: DB):
    subscription = get_or_create_subscription(db, user.id, lock=True)
    subscription = cleanup_expired_analysis_reservations(db, user.id, subscription=subscription)
    return status_payload(subscription)


@router.get("/usage")
def subscription_usage(user: CurrentUser, db: DB):
    subscription = get_or_create_subscription(db, user.id, lock=True)
    subscription = cleanup_expired_analysis_reservations(db, user.id, subscription=subscription)
    rows = db.scalars(
        select(ResumeAnalysisUsage)
        .where(ResumeAnalysisUsage.user_id == user.id)
        .order_by(ResumeAnalysisUsage.created_at.desc())
        .limit(50)
    ).all()
    return {
        **status_payload(subscription),
        "analyses": [
            {
                "id": row.id,
                "resume_id": row.resume_id,
                "status": row.status,
                "credit_consumed": row.credit_consumed,
                "created_at": row.created_at,
            }
            for row in rows
        ],
    }


@router.get("/plans")
def subscription_plans():
    return {"plans": plan_payload(), "checkout_available": get_settings().razorpay_enabled}


@router.get("/payments")
def payment_history(user: CurrentUser, db: DB):
    rows = db.scalars(
        select(PaymentTransaction)
        .where(PaymentTransaction.user_id == user.id)
        .order_by(PaymentTransaction.created_at.desc())
        .limit(100)
    ).all()
    return {"payments": [_transaction_out(row) for row in rows]}


@router.get("/payments/{transaction_id}")
def payment_status(transaction_id: UUID, user: CurrentUser, db: DB):
    transaction = db.scalar(
        select(PaymentTransaction).where(
            PaymentTransaction.id == str(transaction_id),
            PaymentTransaction.user_id == user.id,
        )
    )
    if transaction is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Payment transaction not found.")
    return _transaction_out(transaction)


@router.post("/payments/order")
def create_payment_order(body: CreateOrderIn, user: CurrentUser, db: DB):
    settings = get_settings()
    if not settings.razorpay_enabled:
        raise HTTPException(
            status.HTTP_503_SERVICE_UNAVAILABLE,
            "Premium checkout is unavailable until Razorpay credentials are configured.",
        )
    mode = _razorpay_mode(settings.RAZORPAY_KEY_ID)

    existing = db.scalar(
        select(PaymentTransaction).where(
            PaymentTransaction.user_id == user.id,
            PaymentTransaction.idempotency_key == str(body.idempotency_key),
        )
    )
    if existing:
        if existing.mode != mode:
            raise HTTPException(status.HTTP_409_CONFLICT, "This checkout order belongs to a different Razorpay mode.")
        if existing.status == "PENDING" and existing.provider_order_id:
            if existing.amount_paise != PREMIUM_PRICE_PAISE or existing.currency != "INR":
                raise HTTPException(status.HTTP_409_CONFLICT, "This checkout order does not match the current plan.")
            return {
                **_transaction_out(existing),
                "key_id": settings.RAZORPAY_KEY_ID,
            }
        raise HTTPException(status.HTTP_409_CONFLICT, "This checkout request has already been processed.")

    transaction = PaymentTransaction(
        id=str(uuid4()),
        user_id=user.id,
        plan="PREMIUM",
        amount_paise=PREMIUM_PRICE_PAISE,
        currency="INR",
        provider="razorpay",
        mode=mode,
        idempotency_key=str(body.idempotency_key),
        status="PENDING",
    )
    db.add(transaction)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        existing = db.scalar(
            select(PaymentTransaction).where(
                PaymentTransaction.user_id == user.id,
                PaymentTransaction.idempotency_key == str(body.idempotency_key),
            )
        )
        if existing and existing.mode != mode:
            raise HTTPException(status.HTTP_409_CONFLICT, "This checkout order belongs to a different Razorpay mode.")
        if existing and existing.status == "PENDING" and existing.provider_order_id:
            if existing.amount_paise != PREMIUM_PRICE_PAISE or existing.currency != "INR":
                raise HTTPException(status.HTTP_409_CONFLICT, "This checkout order does not match the current plan.")
            return {
                **_transaction_out(existing),
                "key_id": settings.RAZORPAY_KEY_ID,
            }
        raise HTTPException(status.HTTP_409_CONFLICT, "This checkout request is already in progress.")

    try:
        order = _provider_request(
            "POST",
            "/orders",
            payload={
                "amount": transaction.amount_paise,
                "currency": transaction.currency,
                "receipt": transaction.id,
                "notes": {"transaction_id": transaction.id},
            },
        )
    except HTTPException:
        transaction.status = "FAILED"
        transaction.failure_reason = "order_creation_failed"
        db.commit()
        raise

    order_id = order.get("id")
    if not isinstance(order_id, str) or not order_id:
        transaction.status = "FAILED"
        transaction.failure_reason = "invalid_provider_order"
        db.commit()
        raise HTTPException(status.HTTP_502_BAD_GATEWAY, "Payment provider did not return a valid order.")
    transaction.provider_order_id = order_id
    db.commit()
    db.refresh(transaction)
    return {
        **_transaction_out(transaction),
        "key_id": settings.RAZORPAY_KEY_ID,
    }


@router.post("/payments/verify")
def verify_payment(body: VerifyPaymentIn, user: CurrentUser, db: DB):
    settings = get_settings()
    if not settings.razorpay_enabled:
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, "Payment verification is not configured.")
    transaction = db.scalar(
        select(PaymentTransaction).where(
            PaymentTransaction.id == str(body.transaction_id),
            PaymentTransaction.user_id == user.id,
        )
    )
    if (
        transaction is None
        or transaction.provider != "razorpay"
        or transaction.plan != "PREMIUM"
        or transaction.provider_order_id != body.razorpay_order_id
    ):
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Payment order not found.")

    message = f"{body.razorpay_order_id}|{body.razorpay_payment_id}".encode()
    expected_signature = hmac.new(
        settings.RAZORPAY_KEY_SECRET.encode(),
        message,
        hashlib.sha256,
    ).hexdigest()
    if not hmac.compare_digest(expected_signature, body.razorpay_signature):
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Payment signature verification failed.")

    payment = _provider_request("GET", f"/payments/{body.razorpay_payment_id}")
    if (
        payment.get("status") != "captured"
        or payment.get("order_id") != transaction.provider_order_id
        or payment.get("amount") != transaction.amount_paise
        or payment.get("currency") != transaction.currency
    ):
        raise HTTPException(status.HTTP_409_CONFLICT, "Payment has not been captured for this order.")

    transaction = _complete_payment(
        db,
        transaction,
        payment_id=body.razorpay_payment_id,
        captured_at=_provider_datetime(payment.get("created_at")),
    )
    return _transaction_out(transaction)


@router.post("/payments/failure")
def mark_payment_failed(body: PaymentFailureIn, user: CurrentUser, db: DB):
    transaction = db.scalar(
        select(PaymentTransaction)
        .where(
            PaymentTransaction.id == str(body.transaction_id),
            PaymentTransaction.user_id == user.id,
        )
        .with_for_update()
    )
    if transaction is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Payment transaction not found.")
    if transaction.status == "PENDING":
        transaction.failure_reason = f"checkout_reported_{body.reason}"
        db.commit()
    return _transaction_out(transaction)


@router.post("/cancel")
def cancel_subscription(user: CurrentUser, db: DB):
    subscription = get_or_create_subscription(db, user.id, lock=True)
    if not is_premium_active(subscription):
        raise HTTPException(status.HTTP_409_CONFLICT, "There is no active Premium subscription to cancel.")
    subscription.status = "CANCELLED"
    db.commit()
    db.refresh(subscription)
    return status_payload(subscription)


@router.post("/webhooks/razorpay")
async def razorpay_webhook(
    request: Request,
    db: DB,
    x_razorpay_signature: str | None = Header(default=None),
    x_razorpay_event_id: str | None = Header(default=None),
):
    settings = get_settings()
    if not settings.razorpay_webhook_enabled:
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, "Payment webhooks are not configured.")
    raw_body = await request.body()
    if len(raw_body) > 1_000_000:
        raise HTTPException(status.HTTP_413_REQUEST_ENTITY_TOO_LARGE, "Webhook payload is too large.")
    expected = hmac.new(
        settings.RAZORPAY_WEBHOOK_SECRET.encode(),
        raw_body,
        hashlib.sha256,
    ).hexdigest()
    if not x_razorpay_signature or not hmac.compare_digest(expected, x_razorpay_signature):
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Webhook signature verification failed.")
    try:
        payload = json.loads(raw_body)
    except json.JSONDecodeError as exc:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Webhook payload is invalid.") from exc
    if not isinstance(payload, dict):
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Webhook payload is invalid.")

    event = payload.get("event")
    event_payload = payload.get("payload")
    if not isinstance(event_payload, dict):
        return {"received": True, "ignored": True}
    if event in {"refund.created", "refund.processed", "refund.failed", "refund.speed_changed"}:
        refund_payload = event_payload.get("refund")
        entity = refund_payload.get("entity") if isinstance(refund_payload, dict) else None
    else:
        payment_payload = event_payload.get("payment")
        entity = payment_payload.get("entity") if isinstance(payment_payload, dict) else None
    if not isinstance(entity, dict):
        return {"received": True, "ignored": True}

    if event in {"refund.created", "refund.processed", "refund.failed", "refund.speed_changed"}:
        recorded = _record_refund(db, entity, event)
        return {"received": True, "ignored": not recorded}
    if event != "payment.captured":
        return {"received": True, "ignored": True}

    order_id = entity.get("order_id")
    payment_id = entity.get("id")
    if not isinstance(order_id, str) or not isinstance(payment_id, str):
        return {"received": True, "ignored": True}

    transaction = db.scalar(
        select(PaymentTransaction).where(
            PaymentTransaction.provider == "razorpay",
            PaymentTransaction.provider_order_id == order_id,
        )
    )
    if transaction is None:
        return {"received": True, "ignored": True}
    if (
        entity.get("status") != "captured"
        or entity.get("amount") != transaction.amount_paise
        or entity.get("currency") != transaction.currency
    ):
        raise HTTPException(status.HTTP_409_CONFLICT, "Webhook payment does not match the order.")
    _complete_payment(
        db,
        transaction,
        payment_id=payment_id,
        event_id=x_razorpay_event_id,
        captured_at=_provider_datetime(entity.get("created_at")),
    )
    return {"received": True, "ignored": False}
