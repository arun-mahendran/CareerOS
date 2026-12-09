"""Persist Razorpay mode, capture time, and refund metadata.

Revision ID: 0006
Revises: 0005
"""
from alembic import op
import sqlalchemy as sa


revision = "0006"
down_revision = "0005"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("payment_transactions", sa.Column("mode", sa.String(length=10), nullable=True))
    op.add_column(
        "payment_transactions",
        sa.Column("captured_at", sa.DateTime(timezone=True), nullable=True),
    )
    op.create_check_constraint(
        "ck_payment_transactions_mode",
        "payment_transactions",
        "mode IS NULL OR mode IN ('TEST', 'LIVE')",
    )
    op.create_index(
        "ix_payment_transactions_mode_captured",
        "payment_transactions",
        ["mode", "captured_at"],
    )
    op.create_table(
        "payment_refunds",
        sa.Column("id", sa.String(length=36), nullable=False),
        sa.Column("payment_transaction_id", sa.String(length=36), nullable=False),
        sa.Column("provider_refund_id", sa.String(length=100), nullable=False),
        sa.Column("amount_paise", sa.Integer(), nullable=False),
        sa.Column("currency", sa.String(length=3), nullable=False),
        sa.Column("status", sa.String(length=20), nullable=False),
        sa.Column("refunded_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.CheckConstraint("amount_paise > 0", name="ck_payment_refunds_positive_amount"),
        sa.ForeignKeyConstraint(
            ["payment_transaction_id"],
            ["payment_transactions.id"],
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("provider_refund_id", name="uq_payment_refunds_provider_refund"),
    )
    op.create_index(
        "ix_payment_refunds_transaction",
        "payment_refunds",
        ["payment_transaction_id"],
    )


def downgrade() -> None:
    op.drop_index("ix_payment_refunds_transaction", table_name="payment_refunds")
    op.drop_table("payment_refunds")
    op.drop_index("ix_payment_transactions_mode_captured", table_name="payment_transactions")
    op.drop_constraint("ck_payment_transactions_mode", "payment_transactions", type_="check")
    op.drop_column("payment_transactions", "captured_at")
    op.drop_column("payment_transactions", "mode")
