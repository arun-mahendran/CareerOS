from datetime import datetime, timedelta, timezone

from fastapi import HTTPException, status
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.config import Settings, get_settings
from app.models import ResumeAnalysisUsage, Subscription

PREMIUM_PRICE_PAISE = 9900


def _utcnow() -> datetime:
    return datetime.now(timezone.utc)


def get_or_create_subscription(db: Session, user_id: str, *, lock: bool = False) -> Subscription:
    query = select(Subscription).where(Subscription.user_id == user_id)
    if lock:
        query = query.with_for_update()
    subscription = db.scalar(query)
    if subscription:
        return subscription

    subscription = Subscription(
        user_id=user_id,
        plan="FREE",
        status="ACTIVE",
        free_analyses_total=get_settings().FREE_RESUME_ANALYSIS_CREDITS,
        free_analyses_used=0,
        free_analyses_reserved=0,
    )
    db.add(subscription)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        subscription = db.scalar(select(Subscription).where(Subscription.user_id == user_id))
        if subscription is None:
            raise
        return subscription
    db.refresh(subscription)
    return subscription


def cleanup_expired_analysis_reservations(
    db: Session,
    user_id: str,
    *,
    subscription: Subscription | None = None,
) -> Subscription:
    current_subscription = subscription or get_or_create_subscription(db, user_id, lock=True)
    cutoff = _utcnow() - timedelta(minutes=5)
    expired = db.scalars(
        select(ResumeAnalysisUsage)
        .where(
            ResumeAnalysisUsage.user_id == user_id,
            ResumeAnalysisUsage.status == "PENDING",
            ResumeAnalysisUsage.created_at < cutoff,
        )
        .with_for_update()
        .execution_options(populate_existing=True)
    ).all()
    if not expired:
        return current_subscription

    reserved_count = sum(row.credit_reserved for row in expired)
    current_subscription.free_analyses_reserved = max(
        current_subscription.free_analyses_reserved - reserved_count,
        0,
    )
    for row in expired:
        row.credit_reserved = False
        row.status = "FAILED"
    db.commit()
    db.refresh(current_subscription)
    return current_subscription


def is_premium_active(subscription: Subscription, now: datetime | None = None) -> bool:
    if subscription.plan != "PREMIUM" or subscription.status not in {"ACTIVE", "CANCELLED"}:
        return False
    end = subscription.current_period_end
    if end is None:
        return False
    current = now or _utcnow()
    if end.tzinfo is None:
        current = current.replace(tzinfo=None)
    return end > current


def status_payload(subscription: Subscription, *, now: datetime | None = None) -> dict:
    premium = is_premium_active(subscription, now)
    total = max(subscription.free_analyses_total, 0)
    used = max(subscription.free_analyses_used, 0)
    reserved = max(subscription.free_analyses_reserved, 0)
    remaining = max(total - used - reserved, 0)
    if premium:
        subscription_status = subscription.status
    elif subscription.plan == "PREMIUM":
        subscription_status = "EXPIRED"
    else:
        subscription_status = subscription.status
    return {
        "plan": "PREMIUM" if premium else "FREE",
        "subscription_status": subscription_status,
        "total_free_credits": total,
        "used_free_credits": used,
        "reserved_free_credits": reserved,
        "remaining_free_credits": remaining,
        "analysis_allowed": premium or remaining > 0,
        "upgrade_required": not premium and remaining == 0,
        "current_period_end": subscription.current_period_end,
    }


def require_premium(db: Session, user_id: str) -> Subscription:
    subscription = get_or_create_subscription(db, user_id)
    if not is_premium_active(subscription):
        raise HTTPException(
            status.HTTP_402_PAYMENT_REQUIRED,
            "This feature requires an active CareerOS Premium plan.",
        )
    return subscription


def add_month(start: datetime) -> datetime:
    month = start.month % 12 + 1
    year = start.year + (1 if start.month == 12 else 0)
    if month == 2:
        day = min(start.day, 29 if year % 4 == 0 and (year % 100 != 0 or year % 400 == 0) else 28)
    elif month in {4, 6, 9, 11}:
        day = min(start.day, 30)
    else:
        day = start.day
    return start.replace(year=year, month=month, day=day)


def plan_payload(settings: Settings | None = None) -> list[dict]:
    config = settings or get_settings()
    return [
        {
            "id": "FREE",
            "name": "Free",
            "price_paise": 0,
            "currency": "INR",
            "billing_interval": None,
            "analysis_limit": config.FREE_RESUME_ANALYSIS_CREDITS,
            "features": [
                f"{config.FREE_RESUME_ANALYSIS_CREDITS} free resume analyses",
                "Resume editing and downloads",
                "Resume version history",
                "Job discovery and company insights",
                "General skill gap analysis",
                "Learning roadmap and resources",
                "Application tracking",
                "Interview scheduling and reminders",
            ],
        },
        {
            "id": "PREMIUM",
            "name": "Premium",
            "price_paise": PREMIUM_PRICE_PAISE,
            "currency": "INR",
            "billing_interval": "month",
            "analysis_limit": None,
            "features": [
                "Everything in Free",
                "Unlimited AI resume analysis",
                "Job-specific skill gap analysis",
                "Personalized company compatibility",
            ],
        },
    ]
