"""Add account security state and retain billing rows after account deletion.

Revision ID: 0010
Revises: 0009
"""
from alembic import op
import sqlalchemy as sa


revision = "0010"
down_revision = "0009"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "users",
        sa.Column("password_enabled", sa.Boolean(), server_default=sa.true(), nullable=False),
    )
    # Google-linked accounts may be OAuth-only. Be conservative until a successful
    # password login proves that a usable password exists; mixed accounts are then enabled.
    op.execute(sa.text("""
        UPDATE users SET password_enabled = false
        WHERE id IN (SELECT user_id FROM connected_accounts WHERE provider = 'google')
    """))

    op.add_column(
        "oauth_login_codes",
        sa.Column("purpose", sa.String(length=32), server_default="login", nullable=False),
    )
    op.add_column("oauth_login_codes", sa.Column("nonce", sa.String(length=128), nullable=True))
    op.create_check_constraint(
        "ck_oauth_login_codes_purpose",
        "oauth_login_codes",
        "purpose IN ('login', 'google_reauth_state', 'google_reauth_proof')",
    )

    op.drop_constraint("payment_transactions_user_id_fkey", "payment_transactions", type_="foreignkey")
    op.alter_column(
        "payment_transactions",
        "user_id",
        existing_type=sa.String(length=36),
        nullable=True,
    )
    op.create_foreign_key(
        "fk_payment_transactions_user_id_users",
        "payment_transactions",
        "users",
        ["user_id"],
        ["id"],
        ondelete="SET NULL",
    )


def downgrade() -> None:
    bind = op.get_bind()
    detached = bind.execute(sa.text(
        "SELECT count(*) FROM payment_transactions WHERE user_id IS NULL"
    )).scalar_one()
    if detached:
        raise RuntimeError(
            "Cannot restore cascading payment ownership while retained account-deletion records exist"
        )

    op.drop_constraint("fk_payment_transactions_user_id_users", "payment_transactions", type_="foreignkey")
    op.alter_column(
        "payment_transactions",
        "user_id",
        existing_type=sa.String(length=36),
        nullable=False,
    )
    op.create_foreign_key(
        "payment_transactions_user_id_fkey",
        "payment_transactions",
        "users",
        ["user_id"],
        ["id"],
        ondelete="CASCADE",
    )
    op.drop_constraint("ck_oauth_login_codes_purpose", "oauth_login_codes", type_="check")
    op.drop_column("oauth_login_codes", "nonce")
    op.drop_column("oauth_login_codes", "purpose")
    op.drop_column("users", "password_enabled")
