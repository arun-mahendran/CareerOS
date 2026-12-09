"""Persist resume-analysis usage and subscription payments.

Revision ID: 0005
Revises: 0004
"""
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision = "0005"
down_revision = "0004"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "subscriptions",
        sa.Column("free_analyses_total", sa.Integer(), server_default="3", nullable=False),
    )
    op.add_column(
        "subscriptions",
        sa.Column("free_analyses_used", sa.Integer(), server_default="0", nullable=False),
    )
    op.add_column(
        "subscriptions",
        sa.Column("free_analyses_reserved", sa.Integer(), server_default="0", nullable=False),
    )
    op.alter_column("subscriptions", "free_analyses_total", server_default=None)
    op.alter_column("subscriptions", "free_analyses_used", server_default=None)
    op.alter_column("subscriptions", "free_analyses_reserved", server_default=None)
    op.create_check_constraint(
        "ck_subscriptions_free_analysis_counts",
        "subscriptions",
        "free_analyses_total >= 0 AND free_analyses_used >= 0 AND free_analyses_reserved >= 0 "
        "AND free_analyses_used + free_analyses_reserved <= free_analyses_total",
    )

    op.create_table(
        "resume_analysis_usage",
        sa.Column("id", sa.String(length=36), nullable=False),
        sa.Column("user_id", sa.String(length=36), nullable=False),
        sa.Column("resume_id", sa.String(length=36), nullable=False),
        sa.Column("request_id", sa.String(length=36), nullable=False),
        sa.Column("status", sa.String(length=20), nullable=False),
        sa.Column("credit_reserved", sa.Boolean(), nullable=False),
        sa.Column("credit_consumed", sa.Boolean(), nullable=False),
        sa.Column("result", postgresql.JSONB(astext_type=sa.Text()), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.ForeignKeyConstraint(["resume_id"], ["resume_documents.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("user_id", "request_id", name="uq_resume_analysis_user_request"),
    )
    op.create_index(
        "ix_resume_analysis_user_resume_created",
        "resume_analysis_usage",
        ["user_id", "resume_id", "created_at"],
    )
    op.create_index("ix_resume_analysis_resume", "resume_analysis_usage", ["resume_id"])

    op.create_table(
        "payment_transactions",
        sa.Column("id", sa.String(length=36), nullable=False),
        sa.Column("user_id", sa.String(length=36), nullable=False),
        sa.Column("plan", sa.String(length=40), nullable=False),
        sa.Column("amount_paise", sa.Integer(), nullable=False),
        sa.Column("currency", sa.String(length=3), nullable=False),
        sa.Column("provider", sa.String(length=40), nullable=False),
        sa.Column("provider_order_id", sa.String(length=100), nullable=True),
        sa.Column("provider_payment_id", sa.String(length=100), nullable=True),
        sa.Column("provider_event_id", sa.String(length=100), nullable=True),
        sa.Column("idempotency_key", sa.String(length=36), nullable=False),
        sa.Column("status", sa.String(length=20), nullable=False),
        sa.Column("failure_reason", sa.Text(), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.CheckConstraint("amount_paise > 0", name="ck_payment_transactions_positive_amount"),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("user_id", "idempotency_key", name="uq_payment_user_idempotency"),
        sa.UniqueConstraint("provider", "provider_order_id", name="uq_payment_provider_order"),
        sa.UniqueConstraint("provider", "provider_payment_id", name="uq_payment_provider_payment"),
        sa.UniqueConstraint("provider", "provider_event_id", name="uq_payment_provider_event"),
    )
    op.create_index(
        "ix_payment_transactions_user_created",
        "payment_transactions",
        ["user_id", "created_at"],
    )


def downgrade() -> None:
    op.drop_index("ix_payment_transactions_user_created", table_name="payment_transactions")
    op.drop_table("payment_transactions")
    op.drop_index("ix_resume_analysis_resume", table_name="resume_analysis_usage")
    op.drop_index("ix_resume_analysis_user_resume_created", table_name="resume_analysis_usage")
    op.drop_table("resume_analysis_usage")
    op.drop_constraint("ck_subscriptions_free_analysis_counts", "subscriptions", type_="check")
    op.drop_column("subscriptions", "free_analyses_reserved")
    op.drop_column("subscriptions", "free_analyses_used")
    op.drop_column("subscriptions", "free_analyses_total")
