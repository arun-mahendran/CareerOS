# Request-based in-app reminders

## Scope and deployment

This feature is FastAPI-only. Hosted notifications remain unavailable. Deploy the backend before the frontend because the frontend replaces its existing notification reads with new POST refresh endpoints. Existing GET endpoints remain read-only and supported for older clients, but do not generate reminders.

No migration, dependency, worker, cron job, additional request, or polling interval is added. The FastAPI database must already have Alembic `0009`, its Calendar owner/activity/status/start index, and the existing unique notification constraint `(user_id, dedupe_key)`. Deploying this feature does not change the schema or existing records. New notifications are inserted only when authenticated refresh requests find eligible activities.

To roll back, deploy the previous frontend and backend together. Keep generated notifications and their deduplication keys; no database rollback is required. Re-enabling reminders preserves those keys.

## Request lifecycle and cost

- The existing bell refresh calls `POST /api/v1/notifications/refresh-unread-count`; the existing notifications panel calls `POST /api/v1/notifications/refresh`. Both accept `{ "timezone": "Asia/Kolkata" }`, default to UTC, and return the existing count/list response shapes with `Cache-Control: no-store`.
- The shared service facade supplies the browser's IANA time zone. The backend validates it against PostgreSQL's installed zone database; unknown names fall back to UTC.
- The existing 60-second unread refresh, 30-second staleness, focus behavior, and query invalidation remain unchanged. There are no reminder checks while no refresh requests are received. The list still returns at most 100 rows; the unread count includes all unread rows.
- Generation adds two SELECTs (zone validation and eligible activities) and, only if needed, one bulk INSERT for at most 100 reminders. Application context is joined once, not fetched per event. Eligibility uses owner/activity/status/start predicates and notification deduplication keys supported by existing indexes. Large overdue backlogs drain on subsequent existing refreshes; the query can still inspect multiple overdue activities belonging to that user.
- Including maintenance and response queries, the count endpoint normally performs 4 statements with no inserts or 5 with inserts. The list endpoint normally performs 5 or 6, including its middleware and endpoint maintenance checks. These counts exclude authentication's user lookup, connection health checks, and transaction control. Relative to the old endpoints, this is +2/+3 statements for count and +3/+4 for list.

## Eligibility and lifecycle

Only owner-scoped activities with `activity_status = scheduled` are eligible. Interviews must be strictly in the future and at most 24 hours away. Follow-ups are eligible at their due instant or later; a past due instant produces an overdue reminder. Neither path changes application or event status.

Timed activities use their stored instant. Legacy all-day activities use their UTC-stored calendar date interpreted as midnight in the requesting browser's zone. PostgreSQL applies daylight-saving rules. Bodies include available company, role, event title/round, local scheduled time, and zone name. These are historical snapshots; they are not rewritten when an event changes.

The durable occurrence key contains the event ID, activity kind, scheduled instant at microsecond precision, and all-day flag. Changing the schedule creates a new occurrence, eligible only under its new schedule. Returning to an already-notified identical schedule does not create another notification. Reading or marking all as read retains the key. Completed/cancelled/deleted events cannot generate new reminders. Existing notification history remains intact.

Event row locks serialize generation with edits/deletion. The existing unique constraint plus PostgreSQL `ON CONFLICT DO NOTHING` resolves competing inserts without duplicate notifications or transaction-wide integrity failures. No in-memory deduplication is used.

Reminder links open `/calendar?event=<id>` and fetch the current owner-scoped record through the existing Calendar endpoint. Deleted or unavailable records display a dismissible explanation; temporary failures offer Retry. No notification or linked record from another owner is exposed. An application join also checks ownership before including company/role information.

## Maintenance and compatibility

The replacement count refresh retains the previous unread-count exception only for its exact HTTP method and path; its authenticated handler checks the current database role. Candidates are rejected during maintenance, administrators retain count access, and a forged admin token claim cannot elevate a candidate. The list refresh remains subject to ordinary maintenance middleware. No broad route exemption was added.

Browser and installed PWA use the same facade, query lifecycle, and responsive Calendar dialog. No service-worker, manifest, offline storage, push, email, AI, or external delivery changes are included. Notifications are not delivered while CareerOS is completely closed, and request-triggered delivery is not an exact-time scheduling guarantee.

## Regression verification

From `backend/`, run `venv\Scripts\python.exe -m pytest -p no:cacheprovider tests`. PostgreSQL reminder checks require an explicit `REMINDER_TEST_DATABASE_URL` for a local/isolated database already at `0009`. They clone the relevant tables into connection-local temporary tables and roll back all test data; they never migrate or write the persistent application tables. Tests cover timing boundaries, overdue states, all-day dates, daylight-saving changes, fallback zones, rescheduling, read state, owner isolation, bounded batches, endpoint responses, and replay of a competing eligibility snapshot against the real unique index. The latter verifies the database conflict path, not a multi-connection stress test.

Frontend coverage is in `notification-refresh.test.ts`, `calendar-notification-link.test.tsx`, and adjacent notification/API/Calendar tests. Before release, also exercise real authenticated browser and installed-PWA flows (including bell counts, read-all, mobile layout, event links and deletion fallback), and a multi-connection concurrency/load test in an isolated PostgreSQL database. Automated tests alone do not establish production readiness.
