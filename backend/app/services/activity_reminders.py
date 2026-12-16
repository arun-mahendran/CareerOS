"""Request-triggered reminders. PostgreSQL owns time-zone and concurrency semantics."""
from datetime import datetime, timezone
from urllib.parse import urlencode

from sqlalchemy import text
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from app.models import Notification
from app.utils import utcnow


# The outer start bound uses the 0009 owner/kind/status/start index. The precise
# bound interprets legacy all-day dates as midnight in the requesting user's zone.
# Locking event rows serializes generation with edits/deletion; the unique
# notification key resolves concurrent refreshes without rolling back other work.
ELIGIBLE = text("""
    SELECT e.id, e.activity_kind, e.title, a.company, a.title AS role,
           x.occurrence_key, x.due_at,
           timezone(:zone, x.due_at) AS local_due
    FROM calendar_events e
    CROSS JOIN LATERAL (
      SELECT CASE WHEN e.all_day THEN
        timezone(:zone, timezone('UTC', e.starts_at)::date::timestamp)
        ELSE e.starts_at END AS due_at,
        'calendar:' || e.id || ':' || e.activity_kind || ':' ||
        (extract(epoch FROM e.starts_at) * 1000000)::bigint::text || ':' ||
        e.all_day::text AS occurrence_key
    ) x
    LEFT JOIN tracked_applications a ON a.id=e.application_id AND a.user_id=e.user_id
    WHERE e.user_id=:user_id AND e.activity_status='scheduled'
      AND ((e.activity_kind='INTERVIEW'
            AND e.starts_at >= CAST(:now AS timestamptz) - interval '1 day'
            AND e.starts_at <= CAST(:now AS timestamptz) + interval '2 days'
            AND x.due_at > CAST(:now AS timestamptz)
            AND x.due_at <= CAST(:now AS timestamptz) + interval '24 hours')
        OR (e.activity_kind='FOLLOW_UP'
            AND e.starts_at <= CAST(:now AS timestamptz) + interval '1 day'
            AND x.due_at <= CAST(:now AS timestamptz)))
      AND NOT EXISTS (SELECT 1 FROM notifications n
                      WHERE n.user_id=e.user_id AND n.dedupe_key=x.occurrence_key)
    ORDER BY e.starts_at, e.id
    LIMIT 100
    FOR UPDATE OF e
""")


def generate(db: Session, user_id: str, zone: str = "UTC", *, now: datetime | None = None) -> int:
    # Validate against PostgreSQL's installed IANA database, including on Windows.
    valid_zone = db.scalar(text("SELECT name FROM pg_timezone_names WHERE name=:zone"), {"zone": zone})
    zone = valid_zone or "UTC"
    now = now or utcnow()
    if now.tzinfo is None:
        now = now.replace(tzinfo=timezone.utc)
    rows = db.execute(ELIGIBLE, {"user_id": user_id, "zone": zone, "now": now}).mappings().all()
    values = []
    for row in rows:
        context = " / ".join(v for v in (row["company"], row["role"], row["title"]) if v)
        when = row["local_due"].strftime("%Y-%m-%d at %H:%M") + " (" + zone + ")"
        interview = row["activity_kind"] == "INTERVIEW"
        overdue = row["due_at"] < now
        values.append({
            "user_id": user_id,
            "type": "INTERVIEW" if interview else "APPLICATION",
            "title": "Upcoming interview" if interview else "Overdue follow-up" if overdue else "Follow-up reminder",
            "body": f"{context} is scheduled for {when}." if interview else f"{context} was due {when}." if overdue else f"{context} is due {when}.",
            # Calendar resolves the current owner-scoped record, with a missing-event fallback.
            "link": "/calendar?" + urlencode({"event": row["id"]}),
            "dedupe_key": row["occurrence_key"],
        })
    if not values:
        return 0
    result = db.execute(insert(Notification).values(values).on_conflict_do_nothing(
        index_elements=["user_id", "dedupe_key"],
    ))
    db.commit()
    return result.rowcount
