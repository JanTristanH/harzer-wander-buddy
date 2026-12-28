-- Closes the CAP database objects for the Supabase Data API roles.
--
-- Single source for both paths:
--   * automatic: util/deployDatabase.js runs this file on every start/deployment
--   * manual:    psql -v ON_ERROR_STOP=1 -f util/secureCapDataApi.sql  (or the SQL editor)
-- Run it as the role that owns the CAP tables. The block is atomic and repeatable,
-- changes nothing when everything is already closed, and never touches other objects,
-- default privileges or existing policies. Meaning of the reported issues:
-- docs/data-api-access-review.md
DO $hwb$
DECLARE
  deadline   timestamptz;
  clients    oid[];          -- anon/authenticated, as far as they exist
  names      text[] := '{}'; -- relation names of the deployed CAP model
  check_only constant boolean := coalesce(current_setting('hwb.cap_data_api_check_only', true), '') = 'on';
  managed    oid[];
  has_work   boolean;
  changed    int := 0;
  issues     jsonb := '[]';
  opened     text[] := '{}';
  closed     text[] := '{}';
  blocked    boolean;
  step       text;
  rel        record;
BEGIN
  PERFORM set_config('hwb.cap_data_api_report', '', false);
  PERFORM set_config('hwb.cap_data_api_state', '{"opened": [], "closed": [], "model": []}', false);
  SELECT coalesce(array_agg(oid), '{}') INTO clients
    FROM pg_roles WHERE rolname IN ('anon', 'authenticated');
  IF clients = '{}' THEN
    PERFORM set_config('hwb.cap_data_api_report',
      '{"status": "no_client_roles", "objects": 0, "changed": 0, "issues": []}', false);
    RETURN;
  END IF;

  -- The deployed model names every table AND service view. CAP views run with the
  -- rights of their owner, so RLS on the tables alone would not protect them.
  IF to_regclass('cds_model') IS NOT NULL THEN
    BEGIN
      EXECUTE $q$
        SELECT coalesce(array_agg(left(lower(replace(d.key, '.', '_')), 63)), '{}')
        FROM cds_model m, json_each(m.csn::json -> 'definitions') d
        WHERE d.value ->> 'kind' = 'entity' $q$ INTO names;
    EXCEPTION WHEN OTHERS THEN
      issues := issues || jsonb_build_object('object', 'cds_model', 'issue', 'model_unreadable', 'code', SQLSTATE);
    END;
  END IF;

  -- Name patterns additionally cover leftovers of older models; partitions have free names.
  WITH RECURSIVE cap AS (
    SELECT c.oid FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname IN ('public', current_schema()) AND c.relkind IN ('r', 'p', 'v', 'm')
      AND (c.relname = ANY (names) OR c.relname = 'cds_model'
        OR c.relname LIKE 'hwb\_db\_%' OR c.relname LIKE 'sap\_attachments\_%')
    UNION
    SELECT i.inhrelid FROM pg_inherits i JOIN cap ON cap.oid = i.inhparent
  )
  SELECT coalesce(array_agg(oid), '{}') INTO managed FROM cap;

  SELECT EXISTS (
    SELECT FROM pg_class c WHERE c.oid = ANY (managed) AND (
      (c.relkind IN ('r', 'p') AND NOT c.relrowsecurity)
      OR EXISTS (SELECT FROM aclexplode(c.relacl) a WHERE a.grantee = ANY (0::oid || clients))
      OR EXISTS (SELECT FROM pg_attribute t, aclexplode(t.attacl) a
        WHERE t.attrelid = c.oid AND a.grantee = ANY (0::oid || clients)))
  ) INTO has_work;

  IF has_work AND NOT check_only THEN
    -- Parallel starts wait here and then find the work done. Same key as deployDatabase.js.
    PERFORM set_config('lock_timeout', '5s', true);
    PERFORM pg_advisory_xact_lock(hashtext('hwb-cap-schema'));
    -- Shorter than deadlock_timeout: give up before the running app has to.
    PERFORM set_config('lock_timeout', '500ms', true);
    deadline := clock_timestamp() + interval '3 seconds';

    -- REVOKE closes the access and does not wait for running queries. RLS is the second
    -- layer and needs a short exclusive lock per table, so it comes last.
    FOREACH step IN ARRAY ARRAY['revoke', 'rls'] LOOP
      FOR rel IN
        SELECT c.oid, c.oid::regclass::text AS name, c.relkind, c.relowner, c.relforcerowsecurity,
          c.relkind IN ('r', 'p') AND NOT c.relrowsecurity AS needs_rls,
          EXISTS (SELECT FROM aclexplode(c.relacl) a WHERE a.grantee = ANY (0::oid || clients))
            OR EXISTS (SELECT FROM pg_attribute t, aclexplode(t.attacl) a
              WHERE t.attrelid = c.oid AND a.grantee = ANY (0::oid || clients)) AS needs_revoke
        FROM pg_class c WHERE c.oid = ANY (managed) ORDER BY 2
      LOOP
        CONTINUE WHEN NOT CASE step WHEN 'revoke' THEN rel.needs_revoke ELSE rel.needs_rls END;
        IF NOT pg_has_role(current_user, rel.relowner, 'USAGE') THEN
          IF step = 'revoke' OR NOT rel.needs_revoke THEN
            issues := issues || jsonb_build_object('object', rel.name, 'issue', 'not_owner');
          END IF;
          CONTINUE;
        END IF;
        IF clock_timestamp() > deadline THEN
          issues := issues || jsonb_build_object('object', rel.name, 'issue', step || '_time_limit');
          CONTINUE;
        END IF;

        IF step = 'revoke' THEN
          BEGIN
            EXECUTE format('REVOKE ALL PRIVILEGES ON TABLE %s FROM PUBLIC, %s', rel.oid::regclass,
              (SELECT string_agg(quote_ident(rolname), ', ') FROM pg_roles WHERE oid = ANY (clients)));
            changed := changed + 1;
          EXCEPTION WHEN OTHERS THEN
            issues := issues || jsonb_build_object('object', rel.name, 'issue', 'revoke_failed', 'code', SQLSTATE);
          END;
        ELSE
          -- Everyone who legitimately reads the table must keep seeing rows: this
          -- connection, the owner, other roles with own grants (e.g. a separate runtime
          -- role) and the owners of views on it. Otherwise RLS would silently return no rows.
          SELECT EXISTS (
            SELECT FROM pg_roles r
            WHERE r.oid IN (
              SELECT oid FROM pg_roles WHERE rolname = current_user
              UNION SELECT rel.relowner
              UNION SELECT a.grantee FROM pg_class c, aclexplode(c.relacl) a WHERE c.oid = rel.oid
              UNION SELECT a.grantee FROM pg_attribute t, aclexplode(t.attacl) a WHERE t.attrelid = rel.oid
              UNION SELECT v.relowner FROM pg_depend d
                JOIN pg_rewrite w ON d.classid = 'pg_rewrite'::regclass AND w.oid = d.objid
                JOIN pg_class v ON v.oid = w.ev_class
                WHERE d.refclassid = 'pg_class'::regclass AND d.refobjid = rel.oid AND v.relkind IN ('v', 'm'))
              AND r.oid <> ALL (clients)
              AND NOT (r.rolsuper OR r.rolbypassrls)
              AND NOT (pg_has_role(r.oid, rel.relowner, 'USAGE') AND NOT rel.relforcerowsecurity)
              AND NOT (
                EXISTS (SELECT FROM pg_policy p WHERE p.polrelid = rel.oid AND p.polpermissive AND p.polcmd = '*'
                  AND pg_get_expr(p.polqual, p.polrelid) = 'true'
                  AND coalesce(pg_get_expr(p.polwithcheck, p.polrelid), 'true') = 'true'
                  AND EXISTS (SELECT FROM unnest(p.polroles) g
                    WHERE CASE WHEN g = 0 THEN true ELSE pg_has_role(r.oid, g, 'USAGE') END))
                AND NOT EXISTS (SELECT FROM pg_policy p WHERE p.polrelid = rel.oid AND NOT p.polpermissive))
          ) INTO blocked;
          IF blocked THEN
            issues := issues || jsonb_build_object('object', rel.name, 'issue', 'rls_would_block_role');
          ELSE
            BEGIN
              EXECUTE format('ALTER TABLE %s ENABLE ROW LEVEL SECURITY', rel.oid::regclass);
              changed := changed + 1;
            EXCEPTION WHEN OTHERS THEN
              issues := issues || jsonb_build_object('object', rel.name, 'issue', 'rls_failed', 'code', SQLSTATE);
              -- A busy table: leave the rest to the next start instead of holding locks.
              IF SQLSTATE = '55P03' THEN deadline := clock_timestamp(); END IF;
            END;
          END IF;
        END IF;
      END LOOP;
    END LOOP;
  END IF;

  -- Check the result instead of trusting REVOKE: grants by another grantor, inherited
  -- roles and column grants survive it. The privilege functions include PUBLIC.
  FOR rel IN
    SELECT c.oid::regclass::text AS name, bool_or(g.any_access) AS any_access,
      -- RLS without a matching policy yields no rows; it does not cover TRUNCATE or views.
      bool_or(g.any_access AND (c.relkind NOT IN ('r', 'p') OR NOT c.relrowsecurity
        OR has_table_privilege(r.oid, c.oid, 'TRUNCATE') OR r.rolsuper OR r.rolbypassrls
        OR pg_has_role(r.oid, c.relowner, 'USAGE')
        OR EXISTS (SELECT FROM pg_policy p, unnest(p.polroles) m WHERE p.polrelid = c.oid AND p.polpermissive
          AND CASE WHEN m = 0 THEN true ELSE pg_has_role(r.oid, m, 'USAGE') END))) AS is_open
    FROM pg_class c CROSS JOIN pg_roles r CROSS JOIN LATERAL (
      SELECT has_any_column_privilege(r.oid, c.oid, 'SELECT, INSERT, UPDATE, REFERENCES')
        OR has_table_privilege(r.oid, c.oid, 'DELETE, TRUNCATE, TRIGGER') AS any_access) g
    WHERE c.oid = ANY (managed) AND r.oid = ANY (clients)
    GROUP BY c.oid ORDER BY 1
  LOOP
    IF rel.is_open THEN
      opened := opened || rel.name;
      issues := issues || jsonb_build_object('object', rel.name, 'issue', 'public_access');
    ELSE
      closed := closed || rel.name;
      IF rel.any_access THEN
        issues := issues || jsonb_build_object('object', rel.name, 'issue', 'grant_without_rows');
      END IF;
    END IF;
  END LOOP;

  -- Views outside the CAP model may still pass on CAP data. Only reported, never changed.
  FOR rel IN
    WITH RECURSIVE dep AS (
      SELECT unnest(managed) AS oid
      UNION
      SELECT w.ev_class FROM dep
        JOIN pg_depend d ON d.refclassid = 'pg_class'::regclass AND d.refobjid = dep.oid
          AND d.classid = 'pg_rewrite'::regclass
        JOIN pg_rewrite w ON w.oid = d.objid
    )
    SELECT c.oid::regclass::text AS name FROM dep JOIN pg_class c ON c.oid = dep.oid
    WHERE c.oid <> ALL (managed) AND c.relkind IN ('v', 'm')
      AND NOT coalesce(c.reloptions && ARRAY['security_invoker=true', 'security_invoker=on', 'security_invoker=1'], false)
      AND EXISTS (SELECT FROM unnest(clients) r
        WHERE has_schema_privilege(r, c.relnamespace, 'USAGE')
          AND (has_any_column_privilege(r, c.oid, 'SELECT, INSERT, UPDATE') OR has_table_privilege(r, c.oid, 'DELETE')))
    ORDER BY 1
  LOOP
    issues := issues || jsonb_build_object('object', rel.name, 'issue', 'other_view_access');
  END LOOP;

  -- Lets the deployment tell newly opened objects from those that were open before.
  PERFORM set_config('hwb.cap_data_api_state',
    jsonb_build_object('opened', opened, 'closed', closed, 'model', names)::text, false);
  PERFORM set_config('hwb.cap_data_api_report', jsonb_build_object('status', 'checked',
    'objects', cardinality(managed), 'changed', changed, 'issues', issues)::text, false);
END $hwb$;

SELECT current_setting('hwb.cap_data_api_report') AS report;
