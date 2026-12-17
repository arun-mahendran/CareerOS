"""Track deterministic job skill extraction and mapping provenance.

Revision ID: 0011
Revises: 0010
"""
from alembic import op
import sqlalchemy as sa


revision = "0011"
down_revision = "0010"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "jobs",
        sa.Column("skill_extraction_status", sa.String(20), server_default="PENDING", nullable=False),
    )
    op.add_column("jobs", sa.Column("skill_extraction_fingerprint", sa.String(64), nullable=True))
    op.add_column(
        "jobs",
        sa.Column("skill_extraction_version", sa.Integer(), server_default="0", nullable=False),
    )
    op.add_column("jobs", sa.Column("skill_extracted_at", sa.DateTime(timezone=True), nullable=True))
    op.create_check_constraint(
        "ck_jobs_skill_extraction_status",
        "jobs",
        "skill_extraction_status IN ('PENDING', 'ANALYZED', 'INSUFFICIENT', 'FAILED')",
    )
    op.add_column(
        "job_skills",
        sa.Column("origin", sa.String(20), server_default="manual", nullable=False),
    )
    op.create_check_constraint(
        "ck_job_skills_origin",
        "job_skills",
        "origin IN ('manual', 'extracted')",
    )
    # Existing mappings are conservatively preserved as manually maintained.
    # Drop the misleading ORM default so an unscored extraction does not become level 70.
    op.alter_column("job_skills", "required_level", existing_type=sa.Integer(), server_default=None)


def downgrade() -> None:
    op.alter_column("job_skills", "required_level", existing_type=sa.Integer(), server_default="70")
    op.drop_constraint("ck_job_skills_origin", "job_skills", type_="check")
    op.drop_column("job_skills", "origin")
    op.drop_constraint("ck_jobs_skill_extraction_status", "jobs", type_="check")
    op.drop_column("jobs", "skill_extracted_at")
    op.drop_column("jobs", "skill_extraction_version")
    op.drop_column("jobs", "skill_extraction_fingerprint")
    op.drop_column("jobs", "skill_extraction_status")
