"""PostgreSQL integration checks in temporary tables, rolled back after each test.

Opt in with REMINDER_TEST_DATABASE_URL pointing to an isolated/local PostgreSQL.
Never print this setting. No migrations or persistent data changes are performed.
"""
import os
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, select, text
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.security import get_current_user
from app.models import CalendarEvent, Notification, TrackedApplication, PlatformSettings
from app.models.user import Role
from app.routers.notifications import router
from app.services import activity_reminders, notification_service

NOW = datetime(2026, 12, 16, 12, tzinfo=timezone.utc)


@pytest.fixture
def ctx():
    url = os.environ.get("REMINDER_TEST_DATABASE_URL")
    if not url:
        pytest.skip("requires opt-in local PostgreSQL; uses temporary tables only")
    engine = create_engine(url)
    with engine.connect() as conn:
        outer = conn.begin()
        for table in ("calendar_events", "tracked_applications", "notifications", "platform_settings"):
            conn.execute(text(f"CREATE TEMP TABLE {table} (LIKE public.{table} INCLUDING DEFAULTS INCLUDING CONSTRAINTS INCLUDING INDEXES) ON COMMIT DROP"))
        with Session(bind=conn, join_transaction_mode="create_savepoint", expire_on_commit=False) as db:
            db.add(TrackedApplication(id="app", user_id="owner", job_id="job", company="Company", title="Developer", status="interviewing", follow_up_done=False, history=[]))
            db.add(PlatformSettings(id="global"))
            db.commit()
            current = SimpleNamespace(id="owner", role=Role.CANDIDATE)
            app = FastAPI()
            app.include_router(router)
            app.dependency_overrides[get_db] = lambda: db
            app.dependency_overrides[get_current_user] = lambda: current
            with TestClient(app) as client:
                yield db, client, current
        outer.rollback()
    engine.dispose()


def event(db, kind="INTERVIEW", hours=1, status="scheduled", owner="owner", all_day=False):
    e = CalendarEvent(user_id=owner, type="INTERVIEW" if kind == "INTERVIEW" else "REMINDER",
                      title="Technical round", application_id="app", starts_at=NOW + timedelta(hours=hours),
                      all_day=all_day, activity_kind=kind, activity_status=status)
    db.add(e)
    db.commit()
    return e


@pytest.mark.parametrize("kind,hours,status,expected", [
    ("INTERVIEW", 1, "scheduled", 1), ("INTERVIEW", 24, "scheduled", 1),
    ("INTERVIEW", 25, "scheduled", 0), ("INTERVIEW", -1, "scheduled", 0),
    ("INTERVIEW", 1, "cancelled", 0), ("FOLLOW_UP", 1, "scheduled", 0),
    ("FOLLOW_UP", 0, "scheduled", 1), ("FOLLOW_UP", -72, "scheduled", 1),
    ("FOLLOW_UP", -1, "completed", 0), ("FOLLOW_UP", -1, "cancelled", 0),
])
def test_eligibility(ctx, kind, hours, status, expected):
    db, _, _ = ctx
    e = event(db, kind, hours, status)
    assert activity_reminders.generate(db, "owner", now=NOW) == expected
    assert e.activity_status == status
    if expected:
        n = db.scalar(select(Notification))
        assert "Company" in n.body and "Developer" in n.body and "Technical round" in n.body
        assert n.link == "/calendar?event=" + e.id
        if hours < -24:
            assert n.title == "Overdue follow-up"


def test_read_retry_reschedule_and_delete(ctx):
    db, _, _ = ctx
    e = event(db)
    assert activity_reminders.generate(db, "owner", now=NOW) == 1
    n = db.scalar(select(Notification))
    notification_service.mark_read(db, "owner", n.id)
    assert activity_reminders.generate(db, "owner", now=NOW) == 0
    assert notification_service.unread_count(db, "owner") == 0
    e.starts_at = NOW + timedelta(days=3)
    db.commit()
    assert activity_reminders.generate(db, "owner", now=NOW) == 0
    e.starts_at = NOW + timedelta(hours=3)
    db.commit()
    assert activity_reminders.generate(db, "owner", now=NOW) == 1
    assert notification_service.unread_count(db, "owner") == 1
    db.delete(e)
    db.commit()
    assert activity_reminders.generate(db, "owner", now=NOW) == 0
    assert all(n.link == "/calendar?event=" + e.id for n in db.scalars(select(Notification)))


def test_timezone_and_all_day(ctx):
    db, _, _ = ctx
    event(db, "FOLLOW_UP", -12, all_day=True)  # Dec 16 date-only
    assert activity_reminders.generate(db, "owner", "America/Los_Angeles", now=NOW - timedelta(hours=5)) == 0
    assert activity_reminders.generate(db, "owner", "America/Los_Angeles", now=NOW) == 1
    assert "2026-12-16 at 00:00 (America/Los_Angeles)" in db.scalar(select(Notification)).body


def test_endpoint_ownership_cache_and_read_only_get(ctx, monkeypatch):
    db, client, current = ctx
    monkeypatch.setattr(activity_reminders, "utcnow", lambda: NOW)
    event(db)
    event(db, owner="other")
    assert client.get("/notifications").json() == []
    response = client.post("/notifications/refresh-unread-count", json={"timezone": "Asia/Kolkata"})
    assert response.status_code == 200 and response.json() == {"count": 1}
    assert response.headers["cache-control"] == "no-store"
    listing = client.post("/notifications/refresh", json={"timezone": "Asia/Kolkata"}).json()
    assert len(listing) == 1 and "18:30" in listing[0]["body"]
    current.id = "other"
    assert client.put('/notifications/' + listing[0]['id'] + '/read').status_code == 404


def test_maintenance_blocks_generation(ctx, monkeypatch):
    db, client, _ = ctx
    from app.services.maintenance_service import get_platform_settings
    settings = get_platform_settings(db)
    settings.maintenance_enabled = True
    db.commit()
    event(db)
    response = client.post("/notifications/refresh-unread-count", json={})
    assert response.status_code == 503
    assert notification_service.unread_count(db, "owner") == 0


def test_stale_eligibility_conflict_does_not_recreate_read_notification(ctx, monkeypatch):
    """Replay a competing request's pre-insert snapshot against the real unique index."""
    db, _, _ = ctx
    event(db)
    rows = db.execute(activity_reminders.ELIGIBLE, {"user_id": "owner", "zone": "UTC", "now": NOW}).mappings().all()
    assert activity_reminders.generate(db, "owner", now=NOW) == 1
    notification_service.mark_all(db, "owner")
    execute = db.execute

    def stale_snapshot(statement, *args, **kwargs):
        if statement is activity_reminders.ELIGIBLE:
            return SimpleNamespace(mappings=lambda: SimpleNamespace(all=lambda: rows))
        return execute(statement, *args, **kwargs)

    monkeypatch.setattr(db, "execute", stale_snapshot)
    assert activity_reminders.generate(db, "owner", now=NOW) == 0
    assert len(notification_service.list_for(db, "owner")) == 1
    assert notification_service.unread_count(db, "owner") == 0


def test_daylight_saving_transition_and_invalid_zone(ctx):
    db, _, _ = ctx
    e = event(db)
    e.starts_at = datetime(2026, 3, 8, 7, 30, tzinfo=timezone.utc)
    db.commit()
    assert activity_reminders.generate(db, "owner", "America/New_York", now=e.starts_at - timedelta(hours=1)) == 1
    assert "2026-03-08 at 03:30 (America/New_York)" in db.scalar(select(Notification)).body
    e.starts_at += timedelta(hours=1)
    db.commit()
    assert activity_reminders.generate(db, "owner", "not-a-time-zone", now=e.starts_at - timedelta(hours=1)) == 1
    assert any("08:30 (UTC)" in n.body for n in db.scalars(select(Notification)))


def test_batch_is_bounded_and_next_refresh_drains_backlog(ctx):
    db, _, _ = ctx
    for _ in range(101):
        event(db, "FOLLOW_UP", -1)
    assert activity_reminders.generate(db, "owner", now=NOW) == 100
    assert activity_reminders.generate(db, "owner", now=NOW) == 1
    assert activity_reminders.generate(db, "owner", now=NOW) == 0
    assert notification_service.unread_count(db, "owner") == 101


def test_mismatched_application_owner_is_not_disclosed(ctx):
    db, _, _ = ctx
    event(db, owner="other")  # malformed legacy link, not creatable through the API
    assert activity_reminders.generate(db, "other", now=NOW) == 1
    body = db.scalar(select(Notification)).body
    assert "Company" not in body and "Developer" not in body
