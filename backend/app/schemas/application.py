from datetime import date, datetime

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from app.models.application import AppStatus


class ApplicationIn(BaseModel):
    job_id: str | None = None
    company_name: str | None = None
    role_title: str | None = None
    status: AppStatus = AppStatus.SAVED
    applied_on: date | None = None
    deadline: date | None = None
    resume_id: str | None = None
    url: str | None = None


class ApplicationUpdate(BaseModel):
    applied_on: date | None = None
    deadline: date | None = None
    resume_id: str | None = None
    url: str | None = None


class StatusIn(BaseModel):
    status: AppStatus


class NoteIn(BaseModel):
    body: str


class NoteOut(BaseModel):
    id: str
    body: str
    created_at: datetime


class HistoryOut(BaseModel):
    from_status: str | None
    to_status: str
    changed_at: datetime


class ApplicationOut(BaseModel):
    id: str
    job_id: str | None
    company_name: str
    role_title: str
    status: AppStatus
    applied_on: date | None
    deadline: date | None
    url: str | None
    created_at: datetime
    updated_at: datetime
    notes: list[NoteOut] = []
    history: list[HistoryOut] = []


class CalendarEventIn(BaseModel):
    type: str = "OTHER"
    title: str = Field(min_length=1, max_length=200)
    notes: str | None = None
    location: str | None = Field(default=None, max_length=200)
    all_day: bool = False
    starts_at: datetime
    ends_at: datetime | None = None
    application_id: str | None = None
    interview_id: str | None = None
    activity_kind: str | None = None
    activity_status: str = "scheduled"
    interview_mode: str | None = None
    meeting_url: str | None = Field(default=None, max_length=1000)
    follow_up_purpose: str | None = None
    idempotency_key: str | None = Field(default=None, max_length=200)

    @field_validator("title")
    @classmethod
    def _title(cls, v: str) -> str:
        if not v.strip():
            raise ValueError("Title is required")
        return v.strip()

    @field_validator("type")
    @classmethod
    def _type(cls, v: str) -> str:
        from app.models.notification import EVENT_TYPES
        if v not in EVENT_TYPES:
            raise ValueError("Unknown event category")
        return v

    @field_validator("meeting_url")
    @classmethod
    def _meeting_url(cls, v: str | None) -> str | None:
        if v is None or not v.strip():
            return None
        from urllib.parse import urlparse
        parsed = urlparse(v.strip())
        if parsed.scheme not in {"http", "https"} or not parsed.netloc:
            raise ValueError("Meeting link must be a valid HTTP or HTTPS URL")
        return v.strip()

    @field_validator("activity_kind")
    @classmethod
    def _activity_kind(cls, v: str | None) -> str | None:
        if v not in {None, "INTERVIEW", "FOLLOW_UP"}:
            raise ValueError("Unknown activity kind")
        return v

    @field_validator("activity_status")
    @classmethod
    def _activity_status(cls, v: str) -> str:
        if v not in {"scheduled", "completed", "cancelled"}:
            raise ValueError("Unknown activity status")
        return v

    @field_validator("interview_mode")
    @classmethod
    def _interview_mode(cls, v: str | None) -> str | None:
        if v not in {None, "virtual", "in_person", "phone"}:
            raise ValueError("Unknown interview mode")
        return v

    @field_validator("follow_up_purpose")
    @classmethod
    def _follow_up_purpose(cls, v: str | None) -> str | None:
        if v not in {None, "application_status_inquiry", "interview_follow_up", "recruiter_communication", "offer_follow_up", "other"}:
            raise ValueError("Unknown follow-up purpose")
        return v

    @model_validator(mode="after")
    def _order(self):
        from datetime import timezone
        utc = lambda d: d if d.tzinfo else d.replace(tzinfo=timezone.utc)  # noqa: E731 - stored values may be naive UTC
        if self.ends_at and utc(self.ends_at) < utc(self.starts_at):
            raise ValueError("End must not precede start")
        return self


class CalendarEventPatch(BaseModel):
    type: str | None = None
    title: str | None = None
    notes: str | None = None
    location: str | None = None
    all_day: bool | None = None
    starts_at: datetime | None = None
    ends_at: datetime | None = None
    application_id: str | None = None
    activity_kind: str | None = None
    activity_status: str | None = None
    interview_mode: str | None = None
    meeting_url: str | None = None
    follow_up_purpose: str | None = None


class CalendarEventOut(CalendarEventIn):
    model_config = ConfigDict(from_attributes=True)
    id: str
