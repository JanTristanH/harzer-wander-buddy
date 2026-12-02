-- Run as the database deployer with SELECT on auth.sessions.
-- Pass the dedicated CAP runtime role with psql -v cap_role=<role>.
\set ON_ERROR_STOP on
BEGIN;
CREATE SCHEMA IF NOT EXISTS hwb_private;
REVOKE ALL ON SCHEMA hwb_private FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION hwb_private.has_supabase_session(session_id uuid, subject uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1 FROM auth.sessions AS s
    WHERE s.id = $1 AND s.user_id = $2
      AND (s.not_after IS NULL OR s.not_after > now())
  );
$$;
REVOKE ALL ON FUNCTION hwb_private.has_supabase_session(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT USAGE ON SCHEMA hwb_private TO :"cap_role";
GRANT EXECUTE ON FUNCTION hwb_private.has_supabase_session(uuid, uuid) TO :"cap_role";
COMMIT;
