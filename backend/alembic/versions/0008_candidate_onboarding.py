"""Support explicit candidate onboarding.

Revision ID: 0008
Revises: 0007
"""
from alembic import op
import sqlalchemy as sa


revision = "0008"
down_revision = "0007"
branch_labels = None
depends_on = None


def upgrade() -> None:
    # Existing schema required a target_role, while new profiles use NULL. This
    # predicate preserves the distinction even if registration overlaps deploy.
    # ORM and DB defaults keep new profiles incomplete until onboarding.
    op.execute(sa.text("UPDATE profiles SET onboarded = true WHERE target_role IS NOT NULL"))
    op.alter_column("profiles", "target_role", existing_type=sa.String(length=160), nullable=True)
    op.alter_column(
        "profiles", "onboarded", existing_type=sa.Boolean(), nullable=False,
        server_default=sa.text("false"),
    )


def downgrade() -> None:
    op.alter_column("profiles", "onboarded", existing_type=sa.Boolean(), server_default=None)
    null_roles = op.get_bind().execute(sa.text("SELECT count(*) FROM profiles WHERE target_role IS NULL")).scalar_one()
    if null_roles:
        raise RuntimeError("Cannot downgrade onboarding while profiles have no target role")
    op.alter_column("profiles", "target_role", existing_type=sa.String(length=160), nullable=False)
