-- Application-linked interviews and follow-ups reuse calendar_events.
-- Supabase is the active hosted migration stream. Drizzle 0007_calendar_events.sql
-- is an older alternate stream; this migration is safe if it already created the table.
-- The recorded Supabase history created a minimal saved_jobs table; older hosted
-- installs may already have these workspace fields from database/schema.sql.
ALTER TABLE public.saved_jobs ADD COLUMN IF NOT EXISTS company text;
ALTER TABLE public.saved_jobs ADD COLUMN IF NOT EXISTS title text;
ALTER TABLE public.saved_jobs ADD COLUMN IF NOT EXISTS location text;
ALTER TABLE public.saved_jobs ADD COLUMN IF NOT EXISTS job_type text;
ALTER TABLE public.saved_jobs ADD COLUMN IF NOT EXISTS job_url text;
ALTER TABLE public.saved_jobs ADD COLUMN IF NOT EXISTS career_url text;
ALTER TABLE public.saved_jobs ADD COLUMN IF NOT EXISTS salary text;
ALTER TABLE public.saved_jobs ADD COLUMN IF NOT EXISTS notes text;
ALTER TABLE public.saved_jobs ADD COLUMN IF NOT EXISTS applied_on date;
ALTER TABLE public.saved_jobs ADD COLUMN IF NOT EXISTS follow_up_on date;
ALTER TABLE public.saved_jobs ADD COLUMN IF NOT EXISTS follow_up_done boolean NOT NULL DEFAULT false;
ALTER TABLE public.saved_jobs ADD COLUMN IF NOT EXISTS follow_up_note text;
ALTER TABLE public.saved_jobs ADD COLUMN IF NOT EXISTS interview_at timestamptz;
ALTER TABLE public.saved_jobs ADD COLUMN IF NOT EXISTS resume_id uuid;
ALTER TABLE public.saved_jobs ADD COLUMN IF NOT EXISTS history jsonb NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE public.saved_jobs ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

CREATE TABLE IF NOT EXISTS public.calendar_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT auth.uid(),
  type text NOT NULL DEFAULT 'OTHER',
  title text NOT NULL,
  notes text,
  location text,
  all_day boolean NOT NULL DEFAULT false,
  starts_at timestamptz NOT NULL,
  ends_at timestamptz,
  application_id text,
  interview_id text,
  activity_kind text,
  activity_status text NOT NULL DEFAULT 'scheduled',
  interview_mode text,
  meeting_url text,
  follow_up_purpose text,
  idempotency_key text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ck_calendar_activity_kind CHECK (activity_kind IS NULL OR activity_kind IN ('INTERVIEW','FOLLOW_UP')),
  CONSTRAINT ck_calendar_activity_status CHECK (activity_status IN ('scheduled','completed','cancelled')),
  CONSTRAINT ck_calendar_interview_mode CHECK (interview_mode IS NULL OR interview_mode IN ('virtual','in_person','phone')),
  CONSTRAINT ck_calendar_follow_up_purpose CHECK (follow_up_purpose IS NULL OR follow_up_purpose IN ('application_status_inquiry','interview_follow_up','recruiter_communication','offer_follow_up','other'))
);

ALTER TABLE public.calendar_events ADD COLUMN IF NOT EXISTS interview_id text;
ALTER TABLE public.calendar_events ADD COLUMN IF NOT EXISTS activity_kind text;
ALTER TABLE public.calendar_events ADD COLUMN IF NOT EXISTS activity_status text NOT NULL DEFAULT 'scheduled';
ALTER TABLE public.calendar_events ADD COLUMN IF NOT EXISTS interview_mode text;
ALTER TABLE public.calendar_events ADD COLUMN IF NOT EXISTS meeting_url text;
ALTER TABLE public.calendar_events ADD COLUMN IF NOT EXISTS follow_up_purpose text;
ALTER TABLE public.calendar_events ADD COLUMN IF NOT EXISTS idempotency_key text;

DO $$ BEGIN
  ALTER TABLE public.calendar_events ADD CONSTRAINT ck_calendar_activity_kind
    CHECK (activity_kind IS NULL OR activity_kind IN ('INTERVIEW','FOLLOW_UP'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE public.calendar_events ADD CONSTRAINT ck_calendar_activity_status
    CHECK (activity_status IN ('scheduled','completed','cancelled'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE public.calendar_events ADD CONSTRAINT ck_calendar_interview_mode
    CHECK (interview_mode IS NULL OR interview_mode IN ('virtual','in_person','phone'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE public.calendar_events ADD CONSTRAINT ck_calendar_follow_up_purpose
    CHECK (follow_up_purpose IS NULL OR follow_up_purpose IN ('application_status_inquiry','interview_follow_up','recruiter_communication','offer_follow_up','other'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE INDEX IF NOT EXISTS calendar_events_user_start ON public.calendar_events (user_id, starts_at);
CREATE INDEX IF NOT EXISTS calendar_events_user_activity_start
  ON public.calendar_events (user_id, activity_kind, activity_status, starts_at);
CREATE INDEX IF NOT EXISTS calendar_events_application_id ON public.calendar_events (application_id);
CREATE UNIQUE INDEX IF NOT EXISTS uq_calendar_events_user_idempotency
  ON public.calendar_events (user_id, idempotency_key);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.calendar_events TO authenticated;
GRANT ALL ON public.calendar_events TO service_role;
ALTER TABLE public.calendar_events ENABLE ROW LEVEL SECURITY;
DO $$ BEGIN
  CREATE POLICY "own calendar events" ON public.calendar_events FOR ALL TO authenticated
    USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- Keep events but detach any legacy link that is missing or belongs to another user.
UPDATE public.calendar_events e SET application_id = NULL
WHERE e.application_id IS NOT NULL AND NOT EXISTS (
  SELECT 1 FROM public.saved_jobs a
  WHERE a.id::text = e.application_id AND a.user_id = e.user_id
);

-- Validate the application link and owner on every insert/reassignment.
CREATE OR REPLACE FUNCTION public.validate_calendar_application_owner()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF TG_TABLE_NAME = 'saved_jobs' THEN
    UPDATE public.calendar_events SET application_id = NULL
      WHERE application_id = OLD.id::text;
    RETURN OLD;
  END IF;
  IF NEW.application_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.saved_jobs a
    WHERE a.id::text = NEW.application_id AND a.user_id = NEW.user_id
  ) THEN
    RAISE EXCEPTION 'Application not found for calendar event owner'
      USING ERRCODE = '23503';
  END IF;
  IF NEW.title IS NULL OR length(btrim(NEW.title)) = 0 THEN
    RAISE EXCEPTION 'Title is required';
  END IF;
  IF NEW.ends_at IS NOT NULL AND NEW.ends_at < NEW.starts_at THEN
    RAISE EXCEPTION 'End must not precede start';
  END IF;
  NEW.updated_at := now();
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS calendar_events_application_owner ON public.calendar_events;
CREATE TRIGGER calendar_events_application_owner
  BEFORE INSERT OR UPDATE ON public.calendar_events
  FOR EACH ROW EXECUTE FUNCTION public.validate_calendar_application_owner();
DROP TRIGGER IF EXISTS saved_jobs_detach_calendar_events ON public.saved_jobs;
CREATE TRIGGER saved_jobs_detach_calendar_events
  AFTER DELETE ON public.saved_jobs
  FOR EACH ROW EXECUTE FUNCTION public.validate_calendar_application_owner();
REVOKE EXECUTE ON FUNCTION public.validate_calendar_application_owner() FROM PUBLIC, anon, authenticated;

-- Preserve legacy application dates while making them visible in Calendar.
INSERT INTO public.calendar_events
  (user_id, type, title, notes, all_day, starts_at, application_id, activity_kind,
   activity_status, follow_up_purpose, idempotency_key)
SELECT a.user_id, 'REMINDER',
       'Follow-up: ' || COALESCE(NULLIF(a.company, ''), 'Application') || ' — ' || COALESCE(NULLIF(a.title, ''), 'Job'),
       a.follow_up_note, true, a.follow_up_on::timestamp AT TIME ZONE 'UTC',
       a.id::text, 'FOLLOW_UP', CASE WHEN a.follow_up_done THEN 'completed' ELSE 'scheduled' END,
       'other', 'legacy-follow-up:' || a.id::text
FROM public.saved_jobs a
WHERE a.follow_up_on IS NOT NULL
ON CONFLICT DO NOTHING;

INSERT INTO public.calendar_events
  (user_id, type, title, all_day, starts_at, application_id, activity_kind,
   activity_status, idempotency_key)
SELECT a.user_id, 'INTERVIEW',
       'Interview: ' || COALESCE(NULLIF(a.company, ''), 'Application') || ' — ' || COALESCE(NULLIF(a.title, ''), 'Job'),
       false, a.interview_at, a.id::text, 'INTERVIEW', 'scheduled', 'legacy-interview:' || a.id::text
FROM public.saved_jobs a
WHERE a.interview_at IS NOT NULL
ON CONFLICT DO NOTHING;
