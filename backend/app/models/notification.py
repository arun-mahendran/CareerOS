from datetime import datetime

from sqlalchemy import Boolean, CheckConstraint, DateTime, ForeignKey, Index, String, Text, UniqueConstraint, false
from sqlalchemy.orm import Mapped, mapped_column

from app.core.database import Base, TimestampMixin
from app.models._base import user_fk, uuid_pk

NOTIFICATION_TYPES = ("JOB_ALERT", "COMPANY_ALERT", "MATCH_ALERT", "ROADMAP", "INTERVIEW", "APPLICATION", "SYSTEM")
EVENT_TYPES = ("INTERVIEW", "ASSESSMENT", "APPLICATION_DEADLINE", "PREPARATION", "LEARNING", "REMINDER", "OTHER",
               "PREP_TASK", "ROADMAP_MILESTONE", "DEADLINE")  # last three: legacy values kept readable


class Notification(Base, TimestampMixin):
    __tablename__ = "notifications"
    __table_args__ = (UniqueConstraint("user_id", "dedupe_key", name="uq_notifications_user_dedupe"),)
    id: Mapped[str] = uuid_pk()
    user_id: Mapped[str] = user_fk()
    type: Mapped[str] = mapped_column(String(30), index=True)
    title: Mapped[str] = mapped_column(String(200))
    body: Mapped[str | None] = mapped_column(Text)
    link: Mapped[str | None] = mapped_column(String(300))
    read_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), index=True)
    dedupe_key: Mapped[str | None] = mapped_column(String(200))  # one notification per discovery event


class CalendarEvent(Base, TimestampMixin):
    __tablename__ = "calendar_events"
    __table_args__ = (
        CheckConstraint("activity_kind IS NULL OR activity_kind IN ('INTERVIEW', 'FOLLOW_UP')", name="ck_calendar_activity_kind"),
        CheckConstraint("activity_status IN ('scheduled', 'completed', 'cancelled')", name="ck_calendar_activity_status"),
        CheckConstraint("interview_mode IS NULL OR interview_mode IN ('virtual', 'in_person', 'phone')", name="ck_calendar_interview_mode"),
        CheckConstraint("follow_up_purpose IS NULL OR follow_up_purpose IN ('application_status_inquiry', 'interview_follow_up', 'recruiter_communication', 'offer_follow_up', 'other')", name="ck_calendar_follow_up_purpose"),
        Index("ix_calendar_events_user_activity_start", "user_id", "activity_kind", "activity_status", "starts_at"),
        Index("ix_calendar_events_application_id", "application_id"),
        Index("uq_calendar_events_user_idempotency", "user_id", "idempotency_key", unique=True),
    )
    id: Mapped[str] = uuid_pk()
    user_id: Mapped[str] = user_fk()
    type: Mapped[str] = mapped_column(String(30))
    title: Mapped[str] = mapped_column(String(200))
    notes: Mapped[str | None] = mapped_column(Text)
    starts_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), index=True)
    ends_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    location: Mapped[str | None] = mapped_column(String(200))
    all_day: Mapped[bool] = mapped_column(Boolean, default=False, server_default=false())
    application_id: Mapped[str | None] = mapped_column(String(36), ForeignKey("tracked_applications.id", ondelete="SET NULL"))
    interview_id: Mapped[str | None] = mapped_column(String(36))
    activity_kind: Mapped[str | None] = mapped_column(String(20))
    activity_status: Mapped[str] = mapped_column(String(20), default="scheduled", server_default="scheduled", nullable=False)
    interview_mode: Mapped[str | None] = mapped_column(String(20))
    meeting_url: Mapped[str | None] = mapped_column(String(1000))
    follow_up_purpose: Mapped[str | None] = mapped_column(String(40))
    idempotency_key: Mapped[str | None] = mapped_column(String(200))
