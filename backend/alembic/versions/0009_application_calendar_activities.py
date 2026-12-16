"""Add application-linked interview and follow-up calendar activities.

Revision ID: 0009
Revises: 0008
"""
from alembic import op
import sqlalchemy as sa


revision = "0009"
down_revision = "0008"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("calendar_events", sa.Column("activity_kind", sa.String(20), nullable=True))
    op.add_column("calendar_events", sa.Column("activity_status", sa.String(20), server_default="scheduled", nullable=False))
    op.add_column("calendar_events", sa.Column("interview_mode", sa.String(20), nullable=True))
    op.add_column("calendar_events", sa.Column("meeting_url", sa.String(1000), nullable=True))
    op.add_column("calendar_events", sa.Column("follow_up_purpose", sa.String(40), nullable=True))
    op.add_column("calendar_events", sa.Column("idempotency_key", sa.String(200), nullable=True))

    op.create_check_constraint(
        "ck_calendar_activity_kind", "calendar_events",
        "activity_kind IS NULL OR activity_kind IN ('INTERVIEW', 'FOLLOW_UP')",
    )
    op.create_check_constraint(
        "ck_calendar_activity_status", "calendar_events",
        "activity_status IN ('scheduled', 'completed', 'cancelled')",
    )
    op.create_check_constraint(
        "ck_calendar_interview_mode", "calendar_events",
        "interview_mode IS NULL OR interview_mode IN ('virtual', 'in_person', 'phone')",
    )
    op.create_check_constraint(
        "ck_calendar_follow_up_purpose", "calendar_events",
        "follow_up_purpose IS NULL OR follow_up_purpose IN ('application_status_inquiry', 'interview_follow_up', 'recruiter_communication', 'offer_follow_up', 'other')",
    )
    # Keep old Calendar entries, but clear links that predate ownership checks
    # and no longer point to an application owned by the same account.
    op.execute(sa.text("""
        UPDATE calendar_events e SET application_id = NULL
        WHERE e.application_id IS NOT NULL
          AND NOT EXISTS (
            SELECT 1 FROM tracked_applications a
            WHERE a.id = e.application_id AND a.user_id = e.user_id
          )
    """))
    op.create_foreign_key(
        "fk_calendar_events_application_id", "calendar_events", "tracked_applications",
        ["application_id"], ["id"], ondelete="SET NULL",
    )
    op.create_index("ix_calendar_events_user_activity_start", "calendar_events",
                    ["user_id", "activity_kind", "activity_status", "starts_at"])
    op.create_index("ix_calendar_events_application_id", "calendar_events", ["application_id"])
    op.create_index("uq_calendar_events_user_idempotency", "calendar_events",
                    ["user_id", "idempotency_key"], unique=True)

    # Copy legacy application dates into the calendar once. Original columns remain
    # intact for older clients and make the migration reversible without data loss.
    op.execute(sa.text("""
        INSERT INTO calendar_events
          (id, user_id, type, title, notes, starts_at, ends_at, all_day,
           application_id, activity_kind, activity_status, follow_up_purpose,
           idempotency_key, created_at, updated_at)
        SELECT gen_random_uuid()::text, a.user_id, 'REMINDER',
               'Follow-up: ' || COALESCE(NULLIF(a.company, ''), 'Application') || ' — ' || COALESCE(NULLIF(a.title, ''), 'Job'),
               a.follow_up_note, a.follow_up_on::timestamp AT TIME ZONE 'UTC', NULL, true,
               a.id, 'FOLLOW_UP', CASE WHEN a.follow_up_done THEN 'completed' ELSE 'scheduled' END,
               'other', 'legacy-follow-up:' || a.id, now(), now()
        FROM tracked_applications a
        WHERE a.follow_up_on IS NOT NULL
        ON CONFLICT (user_id, idempotency_key) DO NOTHING
    """))
    op.execute(sa.text("""
        INSERT INTO calendar_events
          (id, user_id, type, title, notes, starts_at, ends_at, all_day,
           application_id, activity_kind, activity_status, idempotency_key, created_at, updated_at)
        SELECT gen_random_uuid()::text, a.user_id, 'INTERVIEW',
               'Interview: ' || COALESCE(NULLIF(a.company, ''), 'Application') || ' — ' || COALESCE(NULLIF(a.title, ''), 'Job'),
               NULL, a.interview_at, NULL, false, a.id, 'INTERVIEW', 'scheduled',
               'legacy-interview:' || a.id, now(), now()
        FROM tracked_applications a
        WHERE a.interview_at IS NOT NULL
        ON CONFLICT (user_id, idempotency_key) DO NOTHING
    """))


def downgrade() -> None:
    op.execute(sa.text("DELETE FROM calendar_events WHERE idempotency_key LIKE 'legacy-follow-up:%' OR idempotency_key LIKE 'legacy-interview:%'"))
    op.drop_index("uq_calendar_events_user_idempotency", table_name="calendar_events")
    op.drop_index("ix_calendar_events_application_id", table_name="calendar_events")
    op.drop_index("ix_calendar_events_user_activity_start", table_name="calendar_events")
    op.drop_constraint("fk_calendar_events_application_id", "calendar_events", type_="foreignkey")
    op.drop_constraint("ck_calendar_follow_up_purpose", "calendar_events", type_="check")
    op.drop_constraint("ck_calendar_interview_mode", "calendar_events", type_="check")
    op.drop_constraint("ck_calendar_activity_status", "calendar_events", type_="check")
    op.drop_constraint("ck_calendar_activity_kind", "calendar_events", type_="check")
    op.drop_column("calendar_events", "idempotency_key")
    op.drop_column("calendar_events", "follow_up_purpose")
    op.drop_column("calendar_events", "meeting_url")
    op.drop_column("calendar_events", "interview_mode")
    op.drop_column("calendar_events", "activity_status")
    op.drop_column("calendar_events", "activity_kind")
