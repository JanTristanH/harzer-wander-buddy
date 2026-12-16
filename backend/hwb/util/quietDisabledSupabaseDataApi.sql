-- Run in the Supabase SQL Editor only for a project with the Data API disabled.
BEGIN;

CREATE SCHEMA IF NOT EXISTS pgrst_no_exposed_schemas;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM pg_depend
    WHERE refclassid = 'pg_namespace'::regclass
      AND refobjid = 'pgrst_no_exposed_schemas'::regnamespace
  ) THEN
    RAISE EXCEPTION 'pgrst_no_exposed_schemas must be empty';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM pg_db_role_setting s
    CROSS JOIN LATERAL unnest(s.setconfig) AS config(setting)
    WHERE s.setrole = 'authenticator'::regrole
      AND (s.setdatabase = 0 OR s.setdatabase = (SELECT oid FROM pg_database WHERE datname = current_database()))
      AND config.setting LIKE 'pgrst.db_schemas=%'
      AND config.setting <> 'pgrst.db_schemas=pgrst_no_exposed_schemas'
  ) THEN
    RAISE EXCEPTION 'authenticator already has a different pgrst.db_schemas override';
  END IF;
END $$;

REVOKE ALL ON SCHEMA pgrst_no_exposed_schemas FROM PUBLIC, anon, authenticated, service_role;
ALTER ROLE authenticator SET pgrst.db_schemas = 'pgrst_no_exposed_schemas';
NOTIFY pgrst;

COMMIT;
