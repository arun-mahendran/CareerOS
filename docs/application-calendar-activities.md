# Application interview and follow-up activities

## Migration history reconciliation

- Backend schema history is Alembic, with head `0008` and CalendarEvent created in `0001`, then extended in `0003` with `location` and `all_day`.
- The active hosted schema path is `frontend/supabase/migrations`; its current two migrations create `saved_jobs` but do not create `calendar_events`.
- Those hosted migrations also define only the minimal application columns. The new migration adds the optional workspace columns from `frontend/database/schema.sql` when absent, using nullable fields or safe defaults so existing application rows remain usable. Existing rows receive `updated_at = now()` where that column was missing.
- `frontend/drizzle/migrations/0007_calendar_events.sql` is an alternate legacy history that may already have created the same hosted table. It is not chained to the Supabase history. The new Supabase migration uses `CREATE TABLE IF NOT EXISTS` and `ADD COLUMN IF NOT EXISTS` to cover both starting states. Do not replay both migration streams against one database.
- `frontend/database/schema.sql` is the new-database bootstrap, not a migration. It is updated to match the hosted activity schema.

## Proposed schema and impact

The change reuses `calendar_events` and adds nullable `activity_kind`, `interview_mode`, `meeting_url`, `follow_up_purpose`, and `idempotency_key`, plus non-null `activity_status` defaulting to `scheduled`. Existing generic Calendar entries continue to have `activity_kind = NULL` and keep their current category and fields. Check constraints limit activity types and states. Indexes support user/activity/date queries, application lookups, and unique idempotency keys per user.

`calendar_events.application_id` gains backend `ON DELETE SET NULL` behavior. Hosted mode validates application ownership in a trigger and clears the link when an application is deleted, retaining the Calendar event. Any preexisting missing or cross-owner application links are detached while their Calendar events remain. Existing legacy application follow-up and interview dates are copied into Calendar activity rows using stable migration keys. Original application columns and all existing Calendar rows remain intact. This avoids making older clients dependent on the new fields.

The migration does not create notification preferences, a worker, a cron job, email, or push delivery. FastAPI now supports [request-based in-app reminders](request-based-reminders.md) through the existing notification refresh lifecycle. Exact-time or closed-app delivery is not promised; hosted notifications remain unavailable.

## Apply procedure (requires separate approval)

No database has been changed by this work. Before applying, back up the target database and inspect its migration state. Apply exactly one matching history per database:

- FastAPI database: from `backend/`, run `alembic upgrade head` after checking `alembic current` and `alembic heads`.
- Hosted Supabase database: apply the new file through the existing Supabase migration workflow after confirming the base `saved_jobs` table and migration state. The migration adds application workspace columns missing from the recorded hosted history. Do not apply the legacy Drizzle history to a database tracked by Supabase migrations.
- New hosted database: use the updated `frontend/database/schema.sql` bootstrap instead of replaying migration history on an empty database.

Review before applying: activity columns/constraints/indexes; row counts and ownership for the imported legacy dates; and that existing calendar entries are unchanged. The keyed inserts make rerunning the data-copy statements idempotent.

## Rollback procedure

Take a fresh backup first. For an Alembic rollback, run `alembic downgrade 0008` from `backend/`. The downgrade removes only rows created by this migration with its reserved `legacy-follow-up:` and `legacy-interview:` idempotency keys, then removes its FK, indexes, checks, and columns. The original date fields remain intact. Any later user edits to those imported Calendar rows will be discarded by this rollback; export them first if needed.

For hosted rollback, use a reviewed SQL rollback only after traffic is stopped and the same backup/export is captured. Run:

```sql
DELETE FROM public.calendar_events
WHERE idempotency_key LIKE 'legacy-follow-up:%'
   OR idempotency_key LIKE 'legacy-interview:%';
DROP TRIGGER IF EXISTS saved_jobs_detach_calendar_events ON public.saved_jobs;
DROP TRIGGER IF EXISTS calendar_events_application_owner ON public.calendar_events;
DROP FUNCTION IF EXISTS public.validate_calendar_application_owner();
DROP INDEX IF EXISTS public.uq_calendar_events_user_idempotency;
DROP INDEX IF EXISTS public.calendar_events_application_id;
DROP INDEX IF EXISTS public.calendar_events_user_activity_start;
ALTER TABLE public.calendar_events DROP CONSTRAINT IF EXISTS ck_calendar_follow_up_purpose;
ALTER TABLE public.calendar_events DROP CONSTRAINT IF EXISTS ck_calendar_interview_mode;
ALTER TABLE public.calendar_events DROP CONSTRAINT IF EXISTS ck_calendar_activity_status;
ALTER TABLE public.calendar_events DROP CONSTRAINT IF EXISTS ck_calendar_activity_kind;
ALTER TABLE public.calendar_events DROP COLUMN IF EXISTS idempotency_key;
ALTER TABLE public.calendar_events DROP COLUMN IF EXISTS follow_up_purpose;
ALTER TABLE public.calendar_events DROP COLUMN IF EXISTS meeting_url;
ALTER TABLE public.calendar_events DROP COLUMN IF EXISTS interview_mode;
ALTER TABLE public.calendar_events DROP COLUMN IF EXISTS activity_status;
ALTER TABLE public.calendar_events DROP COLUMN IF EXISTS activity_kind;
```

Do not drop the table or the `own calendar events` policy: either may predate this migration through the Drizzle history. Preserve all other `calendar_events` rows. The rollback deletes only imported records that still carry their reserved keys; export and manually restore those rows if you want to retain edits made after migration. Leave the application workspace columns added to `saved_jobs` in place: dropping them could remove data written after upgrade, and they are part of the application schema maintained by the bootstrap file.
