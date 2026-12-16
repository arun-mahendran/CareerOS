from datetime import datetime, timezone

from fastapi import APIRouter, HTTPException, Response, status
from pydantic import ValidationError
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError

from app.models import CalendarEvent, TrackedApplication
from app.routers import DB, CurrentUser
from app.schemas.application import CalendarEventIn, CalendarEventOut, CalendarEventPatch
from app.schemas.notification import NotificationOut, UnreadCountOut, NotificationRefresh
from app.services import activity_reminders
from app.services import get_owned, notification_service
from app.services.maintenance_service import require_auth_allowed

router = APIRouter(prefix="/notifications", tags=["Notifications"])
calendar = APIRouter(prefix="/calendar", tags=["Calendar"])


@router.post("/refresh", response_model=list[NotificationOut])
def refresh_notifications(body: NotificationRefresh, response: Response, user: CurrentUser, db: DB):
    require_auth_allowed(db, user.role)
    activity_reminders.generate(db, user.id, body.timezone)
    response.headers["Cache-Control"] = "no-store"
    return notification_service.list_for(db, user.id)


@router.post("/refresh-unread-count", response_model=UnreadCountOut)
def refresh_unread(body: NotificationRefresh, response: Response, user: CurrentUser, db: DB):
    require_auth_allowed(db, user.role)
    activity_reminders.generate(db, user.id, body.timezone)
    response.headers["Cache-Control"] = "no-store"
    return {"count": notification_service.unread_count(db, user.id)}


@router.get("", response_model=list[NotificationOut])
def list_notifications(user: CurrentUser, db: DB, unread: bool = False):
    return notification_service.list_for(db, user.id, unread)


@router.get("/unread-count", response_model=UnreadCountOut)
def unread_count(user: CurrentUser, db: DB):
    require_auth_allowed(db, user.role)
    return {"count": notification_service.unread_count(db, user.id)}


@router.put("/read-all", status_code=status.HTTP_204_NO_CONTENT)
def read_all(user: CurrentUser, db: DB):
    notification_service.mark_all(db, user.id)


@router.put("/{notification_id}/read", response_model=NotificationOut)
def read(notification_id: str, user: CurrentUser, db: DB):
    return notification_service.mark_read(db, user.id, notification_id)


@calendar.get("/events", response_model=list[CalendarEventOut])
def events(user: CurrentUser, db: DB, start: datetime | None = None, end: datetime | None = None,
           type: str | None = None, application_id: str | None = None,
           activity_kind: str | None = None):
    stmt = select(CalendarEvent).where(CalendarEvent.user_id == user.id)
    if type:
        stmt = stmt.where(CalendarEvent.type == type)
    if application_id:
        stmt = stmt.where(CalendarEvent.application_id == application_id)
    if activity_kind:
        stmt = stmt.where(CalendarEvent.activity_kind == activity_kind)
    if start:
        stmt = stmt.where(CalendarEvent.starts_at >= start)
    if end:
        stmt = stmt.where(CalendarEvent.starts_at <= end)
    return db.scalars(stmt.order_by(CalendarEvent.starts_at)).all()


@calendar.get("/events/{event_id}", response_model=CalendarEventOut)
def get_event(event_id: str, user: CurrentUser, db: DB):
    return get_owned(db, CalendarEvent, event_id, user.id)


@calendar.patch("/events/{event_id}", response_model=CalendarEventOut)
def patch_event(event_id: str, body: CalendarEventPatch, user: CurrentUser, db: DB):
    e = get_owned(db, CalendarEvent, event_id, user.id)
    current = CalendarEventOut.model_validate(e, from_attributes=True).model_dump(exclude={"id"})
    current.update(body.model_dump(exclude_unset=True))
    _validate_application_owner(db, user.id, current.get("application_id"))
    try:
        merged = CalendarEventIn(**current)  # re-validate title, category and start/end order
    except ValidationError as err:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, [{"loc": list(x["loc"]), "msg": x["msg"]} for x in err.errors()])
    for k, v in merged.model_dump().items():
        setattr(e, k, v)
    if (e.activity_kind == "FOLLOW_UP" and merged.activity_status == "completed"
            and e.application_id and e.idempotency_key == f"legacy-follow-up:{e.application_id}"):
        application = db.scalar(select(TrackedApplication).where(
            TrackedApplication.id == e.application_id,
            TrackedApplication.user_id == user.id,
        ))
        if application and not application.follow_up_done:
            application.follow_up_done = True
            application.history = [*(application.history or []), {
                "at": datetime.now(timezone.utc).isoformat(),
                "text": "Follow-up marked as done",
                "by": "you",
            }]
    db.commit()
    return e


@calendar.post("/events", response_model=CalendarEventOut, status_code=status.HTTP_201_CREATED)
def create_event(body: CalendarEventIn, user: CurrentUser, db: DB):
    _validate_application_owner(db, user.id, body.application_id)
    if body.idempotency_key:
        existing = db.scalar(select(CalendarEvent).where(
            CalendarEvent.user_id == user.id,
            CalendarEvent.idempotency_key == body.idempotency_key,
        ))
        if existing:
            return existing
    e = CalendarEvent(user_id=user.id, **body.model_dump())
    db.add(e)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        if body.idempotency_key:
            existing = db.scalar(select(CalendarEvent).where(
                CalendarEvent.user_id == user.id,
                CalendarEvent.idempotency_key == body.idempotency_key,
            ))
            if existing:
                return existing
        raise
    return e


@calendar.put("/events/{event_id}", response_model=CalendarEventOut)
def update_event(event_id: str, body: CalendarEventIn, user: CurrentUser, db: DB):
    _validate_application_owner(db, user.id, body.application_id)
    e = get_owned(db, CalendarEvent, event_id, user.id)
    for k, v in body.model_dump().items():
        setattr(e, k, v)
    db.commit()
    return e


def _validate_application_owner(db: DB, user_id: str, application_id: str | None) -> None:
    if application_id is None:
        return
    application = db.scalar(select(TrackedApplication.id).where(
        TrackedApplication.id == application_id,
        TrackedApplication.user_id == user_id,
    ))
    if application is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Application not found")


@calendar.delete("/events/{event_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_event(event_id: str, user: CurrentUser, db: DB):
    db.delete(get_owned(db, CalendarEvent, event_id, user.id))
    db.commit()
