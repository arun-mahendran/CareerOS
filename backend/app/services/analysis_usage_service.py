from uuid import uuid4

from fastapi import HTTPException, status
from sqlalchemy import select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.models import ResumeAnalysisUsage, Subscription
from app.services.subscription_service import (
    cleanup_expired_analysis_reservations,
    get_or_create_subscription,
    is_premium_active,
)


def reserve_analysis(
    db: Session,
    *,
    user_id: str,
    resume_id: str,
    request_id: str,
) -> tuple[ResumeAnalysisUsage, bool]:
    subscription = get_or_create_subscription(db, user_id, lock=True)
    subscription = cleanup_expired_analysis_reservations(
        db,
        user_id,
        subscription=subscription,
    )
    existing = db.scalar(
        select(ResumeAnalysisUsage).where(
            ResumeAnalysisUsage.user_id == user_id,
            ResumeAnalysisUsage.request_id == request_id,
        )
    )
    if existing:
        if existing.resume_id != resume_id:
            raise HTTPException(status.HTTP_409_CONFLICT, "This request identifier was already used.")
        if existing.status == "SUCCEEDED" and existing.result:
            return existing, True
        raise HTTPException(status.HTTP_409_CONFLICT, "This analysis request has already been processed.")

    db.commit()
    credit_reserved = False
    if not is_premium_active(subscription):
        reservation = db.execute(
            update(Subscription)
            .where(
                Subscription.id == subscription.id,
                Subscription.free_analyses_used + Subscription.free_analyses_reserved
                < Subscription.free_analyses_total,
            )
            .values(free_analyses_reserved=Subscription.free_analyses_reserved + 1)
        )
        if reservation.rowcount != 1:
            db.rollback()
            raise HTTPException(
                status.HTTP_402_PAYMENT_REQUIRED,
                "You have used all free resume analyses. Upgrade to Premium to continue.",
            )
        credit_reserved = True
        db.refresh(subscription)

    usage = ResumeAnalysisUsage(
        id=str(uuid4()),
        user_id=user_id,
        resume_id=resume_id,
        request_id=request_id,
        status="PENDING",
        credit_reserved=credit_reserved,
        credit_consumed=False,
    )
    db.add(usage)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        existing = db.scalar(
            select(ResumeAnalysisUsage).where(
                ResumeAnalysisUsage.user_id == user_id,
                ResumeAnalysisUsage.request_id == request_id,
            )
        )
        if existing and existing.resume_id == resume_id and existing.status == "SUCCEEDED" and existing.result:
            return existing, True
        raise HTTPException(status.HTTP_409_CONFLICT, "This analysis request has already been processed.")
    db.refresh(usage)
    return usage, False


def complete_analysis(db: Session, usage_id: str, result: dict) -> ResumeAnalysisUsage:
    usage = db.get(ResumeAnalysisUsage, usage_id)
    if usage is None:
        raise RuntimeError("The analysis reservation could not be found.")
    subscription = get_or_create_subscription(db, usage.user_id, lock=True)
    usage = db.scalar(
        select(ResumeAnalysisUsage)
        .where(ResumeAnalysisUsage.id == usage_id)
        .with_for_update()
        .execution_options(populate_existing=True)
    )
    if usage is None:
        raise RuntimeError("The analysis reservation could not be found.")
    if usage.status == "SUCCEEDED":
        return usage
    if usage.status != "PENDING":
        raise RuntimeError("The analysis reservation is no longer active.")
    if usage.credit_reserved:
        subscription.free_analyses_reserved = max(subscription.free_analyses_reserved - 1, 0)
        subscription.free_analyses_used += 1
        usage.credit_reserved = False
        usage.credit_consumed = True
    usage.status = "SUCCEEDED"
    usage.result = result
    db.commit()
    db.refresh(usage)
    return usage


def fail_analysis(db: Session, usage_id: str) -> None:
    usage = db.get(ResumeAnalysisUsage, usage_id)
    if usage is None:
        return
    subscription = get_or_create_subscription(db, usage.user_id, lock=True)
    usage = db.scalar(
        select(ResumeAnalysisUsage)
        .where(ResumeAnalysisUsage.id == usage_id)
        .with_for_update()
        .execution_options(populate_existing=True)
    )
    if usage is None or usage.status != "PENDING":
        return
    if usage.credit_reserved:
        subscription.free_analyses_reserved = max(subscription.free_analyses_reserved - 1, 0)
        usage.credit_reserved = False
    usage.status = "FAILED"
    db.commit()
