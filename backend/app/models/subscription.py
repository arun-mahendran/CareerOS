from datetime import datetime
from typing import Any

from sqlalchemy import Boolean, CheckConstraint, DateTime, ForeignKey, Index, Integer, JSON, String, Text, UniqueConstraint
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.core.database import Base, TimestampMixin
from app.models._base import uuid_pk


class ResumeAnalysisUsage(Base, TimestampMixin):
    __tablename__ = "resume_analysis_usage"
    __table_args__ = (
        UniqueConstraint("user_id", "request_id", name="uq_resume_analysis_user_request"),
        Index("ix_resume_analysis_user_resume_created", "user_id", "resume_id", "created_at"),
        Index("ix_resume_analysis_resume", "resume_id"),
    )

    id: Mapped[str] = uuid_pk()
    user_id: Mapped[str] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    resume_id: Mapped[str] = mapped_column(ForeignKey("resume_documents.id", ondelete="CASCADE"), nullable=False)
    request_id: Mapped[str] = mapped_column(String(36), nullable=False)
    status: Mapped[str] = mapped_column(String(20), default="PENDING", nullable=False)
    credit_reserved: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    credit_consumed: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    result: Mapped[dict[str, Any] | None] = mapped_column(
        JSON().with_variant(JSONB, "postgresql"),
    )


class PaymentTransaction(Base, TimestampMixin):
    __tablename__ = "payment_transactions"
    __table_args__ = (
        CheckConstraint("amount_paise > 0", name="ck_payment_transactions_positive_amount"),
        CheckConstraint("mode IS NULL OR mode IN ('TEST', 'LIVE')", name="ck_payment_transactions_mode"),
        UniqueConstraint("user_id", "idempotency_key", name="uq_payment_user_idempotency"),
        UniqueConstraint("provider", "provider_order_id", name="uq_payment_provider_order"),
        UniqueConstraint("provider", "provider_payment_id", name="uq_payment_provider_payment"),
        UniqueConstraint("provider", "provider_event_id", name="uq_payment_provider_event"),
        Index("ix_payment_transactions_user_created", "user_id", "created_at"),
        Index("ix_payment_transactions_mode_captured", "mode", "captured_at"),
    )

    id: Mapped[str] = uuid_pk()
    user_id: Mapped[str | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    plan: Mapped[str] = mapped_column(String(40), nullable=False)
    amount_paise: Mapped[int] = mapped_column(Integer, nullable=False)
    currency: Mapped[str] = mapped_column(String(3), default="INR", nullable=False)
    mode: Mapped[str | None] = mapped_column(String(10))
    captured_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    provider: Mapped[str] = mapped_column(String(40), default="razorpay", nullable=False)
    provider_order_id: Mapped[str | None] = mapped_column(String(100))
    provider_payment_id: Mapped[str | None] = mapped_column(String(100))
    provider_event_id: Mapped[str | None] = mapped_column(String(100))
    idempotency_key: Mapped[str] = mapped_column(String(36), nullable=False)
    status: Mapped[str] = mapped_column(String(20), default="PENDING", nullable=False)
    failure_reason: Mapped[str | None] = mapped_column(Text)


class PaymentRefund(Base, TimestampMixin):
    __tablename__ = "payment_refunds"
    __table_args__ = (
        CheckConstraint("amount_paise > 0", name="ck_payment_refunds_positive_amount"),
        UniqueConstraint("provider_refund_id", name="uq_payment_refunds_provider_refund"),
        Index("ix_payment_refunds_transaction", "payment_transaction_id"),
    )

    id: Mapped[str] = uuid_pk()
    payment_transaction_id: Mapped[str] = mapped_column(
        ForeignKey("payment_transactions.id", ondelete="CASCADE"),
        nullable=False,
    )
    provider_refund_id: Mapped[str] = mapped_column(String(100), nullable=False)
    amount_paise: Mapped[int] = mapped_column(Integer, nullable=False)
    currency: Mapped[str] = mapped_column(String(3), nullable=False)
    status: Mapped[str] = mapped_column(String(20), nullable=False)
    refunded_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
