-- 0061 (31/12/2026) — deleting a project's ledger with the app's own role.
--
-- The production app connects as a role that does not own the tables, so the
-- old deletion path (ALTER TABLE ... DISABLE TRIGGER, owner only) failed there
-- with 42501: wiping project data, deleting a project and deleting an account
-- that has one. This file gives that path one narrow door:
--
--  1. manage_purge_ledger(project) deletes the ledger rows of ONE project. It
--     runs with the table owner's rights (SECURITY DEFINER, fixed search_path)
--     and does nothing unless the caller already holds DELETE on both tables.
--  2. The two append-only guards keep their names and their rejection text.
--     They let a row go only when BOTH hold: the transaction is armed for the
--     row's own project, and the statement runs with the TRIGGER privilege on
--     the table, which the app role does not have outside the function.
--
-- A direct UPDATE or DELETE stays rejected for every role, the owner included.
-- The function body is one statement without a separator, because the test
-- runner splits files on it. Re-application is safe (CREATE OR REPLACE).

CREATE OR REPLACE FUNCTION manage_purge_ledger(p_project_id UUID)
  RETURNS TABLE (postings BIGINT, entries BIGINT)
  LANGUAGE sql
  VOLATILE
  SECURITY DEFINER
  SET search_path = pg_catalog, public, pg_temp
AS $fn$
  WITH armed AS MATERIALIZED (
    SELECT set_config('micro.ledger_purge', p_project_id::text, true)
    WHERE has_table_privilege(session_user, 'public.ledger_entry', 'DELETE')
      AND has_table_privilege(session_user, 'public.ledger_posting', 'DELETE')
  ),
  gone_postings AS (
    DELETE FROM public.ledger_posting
    WHERE project_id = p_project_id AND (SELECT count(*) FROM armed) = 1
    RETURNING 1
  ),
  gone_entries AS (
    DELETE FROM public.ledger_entry
    WHERE project_id = p_project_id AND (SELECT count(*) FROM armed) = 1
    RETURNING 1
  )
  SELECT (SELECT count(*) FROM gone_postings), (SELECT count(*) FROM gone_entries)
$fn$;

CREATE OR REPLACE TRIGGER manage_ledger_entry_append_only
  BEFORE UPDATE OR DELETE ON ledger_entry
  FOR EACH ROW
  WHEN (CASE
    WHEN current_setting('micro.ledger_purge', true) = OLD.project_id::text
      AND has_table_privilege(current_user, OLD.tableoid, 'TRIGGER') THEN false
    ELSE (OLD.created_at::text || ' — ledger_entry is append-only (Manage §3.8): UPDATE and DELETE are rejected at the database level')::pg_catalog.int4 IS NULL
  END)
  EXECUTE FUNCTION pg_catalog.suppress_redundant_updates_trigger();

CREATE OR REPLACE TRIGGER manage_ledger_posting_append_only
  BEFORE UPDATE OR DELETE ON ledger_posting
  FOR EACH ROW
  WHEN (CASE
    WHEN current_setting('micro.ledger_purge', true) = OLD.project_id::text
      AND has_table_privilege(current_user, OLD.tableoid, 'TRIGGER') THEN false
    ELSE (OLD.id::text || ' — ledger_posting is append-only (Manage §3.8): UPDATE and DELETE are rejected at the database level')::pg_catalog.int4 IS NULL
  END)
  EXECUTE FUNCTION pg_catalog.suppress_redundant_updates_trigger();
