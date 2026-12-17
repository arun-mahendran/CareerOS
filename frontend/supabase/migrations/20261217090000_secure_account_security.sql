-- Account deletion RPC is callable only by the server-side service role.
-- Delete owner-scoped data in one transaction, then remove the auth identity.
-- Shared job, company, skill, and learning catalogs are deliberately untouched.
-- Supabase access JWTs are stateless and may remain cryptographically valid until
-- expiry after sign-out. Gate owner policies on the live identity and session so
-- revoked tokens cannot keep reading or writing owner-scoped rows.
CREATE OR REPLACE FUNCTION public.is_current_user_active()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, auth
AS $function$
  SELECT EXISTS (
    SELECT 1
    FROM auth.users u
    JOIN auth.sessions s ON s.user_id = u.id
    WHERE u.id = auth.uid()
      AND s.id::text = (auth.jwt() ->> 'session_id')
  );
$function$;

REVOKE ALL ON FUNCTION public.is_current_user_active() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_current_user_active() TO authenticated, service_role;

DROP POLICY IF EXISTS "own profile select" ON public.profiles;
CREATE POLICY "own profile select" ON public.profiles FOR SELECT TO authenticated
  USING (auth.uid() = id AND public.is_current_user_active());
DROP POLICY IF EXISTS "own profile insert" ON public.profiles;
CREATE POLICY "own profile insert" ON public.profiles FOR INSERT TO authenticated
  WITH CHECK (auth.uid() = id AND public.is_current_user_active());
DROP POLICY IF EXISTS "own profile update" ON public.profiles;
CREATE POLICY "own profile update" ON public.profiles FOR UPDATE TO authenticated
  USING (auth.uid() = id AND public.is_current_user_active())
  WITH CHECK (auth.uid() = id AND public.is_current_user_active());

DROP POLICY IF EXISTS "own saved all" ON public.saved_jobs;
CREATE POLICY "own saved all" ON public.saved_jobs FOR ALL TO authenticated
  USING (auth.uid() = user_id AND public.is_current_user_active())
  WITH CHECK (auth.uid() = user_id AND public.is_current_user_active());

DROP POLICY IF EXISTS "own calendar events" ON public.calendar_events;
CREATE POLICY "own calendar events" ON public.calendar_events FOR ALL TO authenticated
  USING (auth.uid() = user_id AND public.is_current_user_active())
  WITH CHECK (auth.uid() = user_id AND public.is_current_user_active());

DROP POLICY IF EXISTS "Own resumes select" ON public.resumes;
CREATE POLICY "Own resumes select" ON public.resumes FOR SELECT TO authenticated
  USING (auth.uid() = user_id AND public.is_current_user_active());
DROP POLICY IF EXISTS "Own resumes insert" ON public.resumes;
CREATE POLICY "Own resumes insert" ON public.resumes FOR INSERT TO authenticated
  WITH CHECK (auth.uid() = user_id AND public.is_current_user_active());
DROP POLICY IF EXISTS "Own resumes update" ON public.resumes;
CREATE POLICY "Own resumes update" ON public.resumes FOR UPDATE TO authenticated
  USING (auth.uid() = user_id AND public.is_current_user_active())
  WITH CHECK (auth.uid() = user_id AND public.is_current_user_active());
DROP POLICY IF EXISTS "Own resumes delete" ON public.resumes;
CREATE POLICY "Own resumes delete" ON public.resumes FOR DELETE TO authenticated
  USING (auth.uid() = user_id AND public.is_current_user_active());

DO $policy$
DECLARE
  table_name text;
BEGIN
  FOREACH table_name IN ARRAY ARRAY[
    'roadmap_progress', 'roadmap_preferences', 'roadmap_study_logs',
    'user_skills', 'learning_resource_progress', 'interview_sessions'
  ] LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', 'owner only', table_name);
    EXECUTE format(
      'CREATE POLICY %I ON public.%I FOR ALL TO authenticated USING (auth.uid() = user_id AND public.is_current_user_active()) WITH CHECK (auth.uid() = user_id AND public.is_current_user_active())',
      'owner only', table_name
    );
  END LOOP;
END
$policy$;

CREATE OR REPLACE FUNCTION public.delete_careeros_account(target_user_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
BEGIN
  IF target_user_id IS NULL OR NOT EXISTS (SELECT 1 FROM auth.users WHERE id = target_user_id) THEN
    RAISE EXCEPTION 'Account not found' USING ERRCODE = 'P0002';
  END IF;

  DELETE FROM public.calendar_events WHERE user_id = target_user_id;
  DELETE FROM public.saved_jobs WHERE user_id = target_user_id;
  DELETE FROM public.roadmap_progress WHERE user_id = target_user_id;
  DELETE FROM public.roadmap_preferences WHERE user_id = target_user_id;
  DELETE FROM public.roadmap_study_logs WHERE user_id = target_user_id;
  DELETE FROM public.user_skills WHERE user_id = target_user_id;
  DELETE FROM public.learning_resource_progress WHERE user_id = target_user_id;
  DELETE FROM public.interview_sessions WHERE user_id = target_user_id;
  DELETE FROM public.resumes WHERE user_id = target_user_id;
  DELETE FROM public.profiles WHERE id = target_user_id;
  DELETE FROM auth.users WHERE id = target_user_id;

  IF FOUND IS FALSE THEN
    RAISE EXCEPTION 'Account deletion did not remove the identity' USING ERRCODE = 'P0002';
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.delete_careeros_account(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.delete_careeros_account(uuid) TO service_role;
