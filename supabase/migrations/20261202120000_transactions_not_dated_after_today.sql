-- NO TRANSACTION DATED AFTER TODAY: THE DATABASE'S BACKSTOP.
--
-- The owner's ruling (1-2 Dec 2026): "Nothing with a forward date can impact
-- today's real balance." A transaction records money that HAS moved, so a
-- real one is never dated after today. The app enforces that at every entry
-- point (src/utils/futureDate.ts, #699). This file is for the writers that do
-- not pass through the app's own rule: the browser writes the ledger straight
-- to this database under row security, so a script holding a sign-in could
-- otherwise store a date the app would never offer.
--
-- WHAT IT REFUSES. A row trigger on public.transactions refuses, aloud, by
-- name (`date_after_today`), an INSERT whose date is after ledger_today() + 1,
-- and an UPDATE that MOVES a date there. An UPDATE that leaves the date as it
-- was is never refused, so a row dated after today before this rule existed
-- can still have its category, amount or note changed. That is the app's rule
-- too (futureDateRefusal's `unchangedFrom`).
--
-- WHY ONE DAY OF TOLERANCE. "Today" here is the calendar day in Europe/London
-- (`ledger_today()`), named through `AT TIME ZONE`, never CURRENT_DATE: the
-- database session runs in UTC, and the UTC day is yesterday from midnight
-- until one in the morning all summer. The app reads the person's own clock,
-- which can run ahead of London: someone abroad east of here, or a device a
-- few minutes fast at midnight. Refusing their honest "today" would be the
-- backstop overruling the rule it backs. So the database refuses only what is
-- after TOMORROW; the app stays strict. A row dated tomorrow can therefore be
-- stored by a writer that bypasses the app, and that is the accepted cost.
--
-- WHO IT DOES NOT APPLY TO. Exactly as refuse_write_without_plan
-- (20261130120000) decides it: `service_role`, and any role that bypasses row
-- security. That is the server: the bank feed (api/banking/sync-transactions,
-- api/cron/bank-feeds), the statement-file imports (api/data/import-transactions,
-- where the importers already leave such rows out) and the Claude connector
-- (api/mcp, which refuses the date itself). A feed row a bank dates a day or
-- two ahead is not refused here; the feed answers for its own dates.
--
-- TWO BROWSER WRITERS THAT ARE NOT THE SERVER:
--   * the Microsoft Money import (direct table inserts through the signed-in
--     client, src/services/import/msMoney/msMoneyImport.ts) IS held to it. It
--     leaves every row dated after today out of its plan before it writes
--     (src/services/import/msMoney/transform.ts), so it does not reach it;
--   * restore from a backup (restore_user_chunk, called with the signed-in
--     client from src/services/backupService.ts) is NOT. See below.
--
-- A RESTORE IS LET THROUGH (owner, 2 Dec 2026: "Let the restore through"). A
-- restore puts a ledger back as it was, and the rule everywhere else is that a
-- row keeps a date it already carries. So restore_user_chunk sets the
-- transaction-local setting `reckley.restoring`, and the trigger stands aside
-- while it is set: the same mechanism by which wipe_user_financial_data sets
-- `reckley.erasing` and refuse_write_without_plan honours it (20261130120000).
-- finalize_user_restore is NOT redefined: it rewrites links and parents, never
-- a date, and this trigger fires only on INSERT or on an UPDATE OF date.
--
-- WHY THAT DOOR IS ACCEPTABLE, and exactly how wide it is:
--   * the setting is transaction-local (set_config(..., true)): it ends with
--     the restore chunk's own transaction, which is the single RPC call;
--   * a signed-in session cannot set it itself. PostgREST runs only functions
--     in the exposed schema, `public` (this repo has no supabase/config.toml
--     widening it, and Supabase's default exposes public and graphql_public);
--     set_config lives in pg_catalog. Checked on 2 Dec 2026: no function in
--     public sets a setting whose NAME a caller supplies (every set_config in
--     the migrations names its setting literally), and no public function a
--     signed-in role can call runs SQL a caller supplies (the dynamic EXECUTEs
--     are migration-time DO blocks, or restore_user_chunk's SELECT of the
--     catalogue's constant defaults);
--   * the only function that sets it is restore_user_chunk itself, which is
--     SECURITY INVOKER: what it writes still passes row security, so it writes
--     into the caller's own ledger and nobody else's.
-- So a person can store a row dated after today only in their own ledger, and
-- only through the restore. Be clear that this is not only "while restoring a
-- backup into an empty login": restore_user_chunk refuses a non-empty login
-- only on its `accounts` chunk, so a signed-in caller who posts a
-- `transactions` chunk to it directly can add rows, any date, to the ledger
-- they already have. The guard is a backstop against writers that bypass the
-- app; this one bypasses the guard in the one place the owner chose, for one
-- person's own data. The pre-flight count below says whether any ledger holds
-- such a row today, which is what a backup taken from it would carry.
--
-- NO PIN. ledger_today() reads the clock and nothing else. A setting a test
-- harness could set would be a setting a signed-in session could set too, and
-- the guard would have a switch beside it. The proof
-- (scripts/local-db/future-date.test.sql) states its dates relative to
-- ledger_today() instead, so it needs none. (`reckley.restoring` is not a pin:
-- it does not move "today", and only the restore's own function sets it.)
--
-- NOTHING IS REWRITTEN OR DELETED. Existing rows keep their dates.
--
-- PRE-FLIGHT, to run (read-only) BEFORE applying, in the SQL editor. It
-- counts and names nothing:
--
--   SELECT count(*)                AS transactions_after_tomorrow,
--          count(DISTINCT user_id) AS accounts_holding_one
--     FROM public.transactions
--    WHERE date > (now() AT TIME ZONE 'Europe/London')::date + 1;
--
-- Apply with `npm run db:migrate` from the worktree (supabase/migrations/README.md).

DO $$
BEGIN
  IF to_regclass('public.transactions') IS NULL THEN
    RAISE EXCEPTION 'wrong_base_missing_transactions: public.transactions does not exist.'
      USING ERRCODE = 'P0001',
            HINT = 'Apply the migrations in order with `npm run db:migrate`.';
  END IF;
  -- restore_user_chunk is redefined below from 20260819150000's body. If the
  -- live function is not at least that one (it lacks the forecast_adjustments
  -- branch that file added), the copy below would replace something this file
  -- has not read. Refuse instead.
  IF to_regprocedure('public.restore_user_chunk(text, jsonb, uuid)') IS NULL
     OR pg_catalog.strpos(pg_catalog.pg_get_functiondef(to_regprocedure('public.restore_user_chunk(text, jsonb, uuid)')), 'forecast_adjustments') = 0 THEN
    RAISE EXCEPTION 'wrong_base_restore_user_chunk: the live restore_user_chunk is not the one 20260819150000 defines.'
      USING ERRCODE = 'P0001',
            HINT = 'Review restore_user_chunk by hand before letting this migration redefine it.';
  END IF;
END
$$;

CREATE OR REPLACE FUNCTION public.ledger_today()
RETURNS date
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
  SELECT (pg_catalog.now() AT TIME ZONE 'Europe/London')::date;
$$;

COMMENT ON FUNCTION public.ledger_today() IS
  'Today as a calendar day in Europe/London, the day the ledger''s "after today" rule is measured against. The database''s copy of src/utils/futureDate.ts isoDayIn(SERVER_TIME_ZONE).';

REVOKE ALL ON FUNCTION public.ledger_today() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.ledger_today() TO anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.refuse_transaction_dated_after_today()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  -- The server, and anything row security does not apply to. The same test
  -- refuse_write_without_plan makes, so the two guards agree on who is exempt.
  IF current_user = 'service_role'
     OR EXISTS (
       SELECT 1 FROM pg_catalog.pg_roles r
       WHERE r.rolname = current_user AND (r.rolsuper OR r.rolbypassrls)
     ) THEN
    RETURN NEW;
  END IF;

  -- A restore puts a ledger back as it was (owner, 2 Dec 2026). Set only by
  -- restore_user_chunk below, transaction-local; see the header for why that
  -- door is acceptable and how wide it is.
  IF current_setting('reckley.restoring', true) = 'on' THEN
    RETURN NEW;
  END IF;

  -- A date the row already carries stands, whatever it is.
  IF TG_OP = 'UPDATE' AND NEW.date IS NOT DISTINCT FROM OLD.date THEN
    RETURN NEW;
  END IF;

  IF NEW.date > public.ledger_today() + 1 THEN
    RAISE EXCEPTION 'date_after_today: that date is after today, and a transaction records money that has moved. Nothing was saved.'
      USING ERRCODE = 'P0001',
            DETAIL = pg_catalog.format('Dated %s; today in the UK is %s.', NEW.date, public.ledger_today()),
            HINT = 'Choose today or an earlier day.';
  END IF;

  RETURN NEW;
END;
$$;

COMMENT ON FUNCTION public.refuse_transaction_dated_after_today() IS
  'Row trigger on transactions: refuses, aloud (date_after_today), a date after ledger_today() + 1 on INSERT, or a date MOVED there on UPDATE. Stands aside for the service role, and for a restore (reckley.restoring, set by restore_user_chunk). See 20261202120000.';

DROP TRIGGER IF EXISTS transactions_not_dated_after_today ON public.transactions;
CREATE TRIGGER transactions_not_dated_after_today
  BEFORE INSERT OR UPDATE OF date ON public.transactions
  FOR EACH ROW EXECUTE FUNCTION public.refuse_transaction_dated_after_today();

-- ── The restore is let through ──────────────────────────────────────────────
-- Copied exactly from 20260819150000_forecast_adjustments.sql, the newest
-- migration that defines restore_user_chunk (after 20260807083000,
-- 20260811090000 and 20260812140000), with ONE line added: the
-- set_config('reckley.restoring', ...) beside app.split_rpc. Grants and the
-- comment are untouched by CREATE OR REPLACE.
CREATE OR REPLACE FUNCTION public.restore_user_chunk(
  p_entity  text,
  p_rows    jsonb,
  p_user_id uuid DEFAULT NULL
)
RETURNS bigint
LANGUAGE plpgsql SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_owner    uuid;
  v_clerk    text;
  v_rows     jsonb;
  v_n        bigint := 0;
  -- The table p_entity names, if it names one. Only ever used to READ that
  -- table's defaults; which table is WRITTEN is decided by the chain below.
  v_table    oid;
  -- The SELECT list of that table's applicable defaults, built from the
  -- catalogue. NULL when the table has none, which is the common case.
  v_select   text;
  -- Those defaults, evaluated: {column: value}. Empty until proven otherwise,
  -- so every path through this function that does not fill it in behaves
  -- exactly as this function did before.
  v_defaults jsonb := '{}'::jsonb;
BEGIN
  v_owner := COALESCE(p_user_id, public.requesting_user_id());
  IF v_owner IS NULL THEN
    RAISE EXCEPTION 'owner_unknown: could not establish which login to restore into'
      USING ERRCODE = '42501';
  END IF;

  IF jsonb_typeof(p_rows) <> 'array' THEN
    RAISE EXCEPTION 'rows_not_an_array: each chunk must be a JSON array of whole rows'
      USING ERRCODE = '22023';
  END IF;

  IF jsonb_array_length(p_rows) = 0 THEN
    RETURN 0;
  END IF;

  -- The precondition, checked on the first chunk. accounts always leads the
  -- order, so this fires before a single row lands.
  IF p_entity = 'accounts' AND NOT public.user_financial_data_is_empty(v_owner) THEN
    RAISE EXCEPTION 'restore_target_not_empty: this login already holds data — clear it first, because restoring on top would mix two datasets and silently re-date your history'
      USING ERRCODE = 'P0001',
            HINT = 'Erase everything first, or restore into a fresh login.';
  END IF;

  -- Whitelists the split guard for this transaction so restored split parents
  -- can carry is_split = true. Same mechanism set_transaction_splits uses.
  PERFORM set_config('app.split_rpc', '1', true);

  -- A restore puts a ledger back as it was, dates included (owner, 2 Dec 2026:
  -- "Let the restore through"). The date guard of this file stands aside while
  -- this is set; transaction-local, like app.split_rpc above, so it ends with
  -- this chunk's own transaction. The ONLY line added to 20260819150000's body.
  PERFORM set_config('reckley.restoring', 'on', true);

  -- ── What the past did not know ────────────────────────────────────────────
  -- The defaults this schema would apply to a row that stays silent about a
  -- column — read from the catalogue rather than remembered, so a column added
  -- after this file was written is covered without anybody thinking of it.
  --
  -- Restricted to NOT NULL columns because that is exactly the class whose
  -- omission is FATAL: a nullable column takes the NULL and the row lands, and
  -- filling one in would overwrite a deliberate absence (money that was never
  -- stated, an is_reconciled that means "ask is_cleared").
  --
  -- Restricted to Const defaults, and to columns outside the primary key,
  -- because a generated default invents an identity or a time. See the header.
  --
  -- Not found, not a table, or nothing applicable: v_defaults stays empty and
  -- the merge below is a no-op.
  SELECT c.oid INTO v_table
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
   WHERE n.nspname = 'public' AND c.relname = p_entity AND c.relkind = 'r';

  IF v_table IS NOT NULL THEN
    SELECT string_agg(format('%s AS %I', pg_get_expr(d.adbin, d.adrelid), a.attname), ', '
                      ORDER BY a.attnum)
      INTO v_select
      FROM pg_attribute a
      JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
     WHERE a.attrelid = v_table
       AND a.attnum > 0
       AND NOT a.attisdropped
       AND a.attnotnull
       AND d.adbin::text LIKE '{CONST%'
       AND NOT EXISTS (
             SELECT 1 FROM pg_index i
              WHERE i.indrelid = a.attrelid
                AND i.indisprimary
                AND a.attnum = ANY(i.indkey));

    IF v_select IS NOT NULL THEN
      -- Only ever a SELECT of literals: the filter above admits no expression
      -- that can call anything.
      EXECUTE format('SELECT to_jsonb(d) FROM (SELECT %s) AS d', v_select)
         INTO v_defaults;
    END IF;
  END IF;

  -- Re-own every row to the caller, and strip the columns that must not travel:
  --   plaid_* are GLOBALLY unique, so restoring them collides with whoever
  --     exported the file;
  --   connection_id points at bank_connections, which a backup deliberately
  --     does not carry (it holds credentials);
  --   the two self-references and the transactions<->splits cycle are deferred
  --     to finalize_user_restore because no constraint here is DEFERRABLE.
  --
  -- Then lay the defaults UNDERNEATH the result, which is where the file wins:
  -- `v_defaults || stated` keeps every key the file states, including a
  -- deliberate null on a nullable column, and answers only for keys it does not
  -- state. The subtraction first turns "stated as null on a column that cannot
  -- hold null" into "not stated", because no legal export could have produced
  -- it — see the header. Only keys that carry a default are considered, so a
  -- NOT NULL column WITHOUT one still refuses a null, loudly, as it must.
  SELECT jsonb_agg(
           v_defaults || (stated.doc - ARRAY(
             SELECT k
               FROM jsonb_object_keys(v_defaults) AS k
              WHERE stated.doc -> k = 'null'::jsonb)))
    INTO v_rows
    FROM (
      SELECT CASE p_entity
               WHEN 'accounts' THEN
                 (e - 'plaid_account_id' - 'plaid_connection_id')
                   || jsonb_build_object('user_id', v_owner, 'parent_account_id', NULL)
               WHEN 'transactions' THEN
                 (e - 'plaid_transaction_id' - 'connection_id'
                    - 'external_transaction_id' - 'external_provider')
                   || jsonb_build_object('user_id', v_owner,
                                         'linked_transfer_id', NULL,
                                         'linked_transfer_split_id', NULL)
               ELSE
                 e || jsonb_build_object('user_id', v_owner)
             END AS doc
        FROM jsonb_array_elements(p_rows) AS e
    ) AS stated;

  IF p_entity = 'accounts' THEN
    INSERT INTO public.accounts
    SELECT r.* FROM jsonb_populate_recordset(NULL::public.accounts, v_rows) AS r;

  ELSIF p_entity = 'categories' THEN
    -- Sent level by level (type, then sub, then detail) so parent_id always
    -- resolves and categories_user_id_name_parent_id_key cannot be tripped by
    -- two same-named details under different parents.
    INSERT INTO public.categories
    SELECT r.* FROM jsonb_populate_recordset(NULL::public.categories, v_rows) AS r;

  ELSIF p_entity = 'transactions' THEN
    INSERT INTO public.transactions
    SELECT r.* FROM jsonb_populate_recordset(NULL::public.transactions, v_rows) AS r;

  ELSIF p_entity = 'transaction_splits' THEN
    INSERT INTO public.transaction_splits
    SELECT r.* FROM jsonb_populate_recordset(NULL::public.transaction_splits, v_rows) AS r;

  ELSIF p_entity = 'budgets' THEN
    INSERT INTO public.budgets
    SELECT r.* FROM jsonb_populate_recordset(NULL::public.budgets, v_rows) AS r;

  ELSIF p_entity = 'goals' THEN
    INSERT INTO public.goals
    SELECT r.* FROM jsonb_populate_recordset(NULL::public.goals, v_rows) AS r;

  ELSIF p_entity = 'goal_contributions' THEN
    INSERT INTO public.goal_contributions
    SELECT r.* FROM jsonb_populate_recordset(NULL::public.goal_contributions, v_rows) AS r;

  ELSIF p_entity = 'investments' THEN
    INSERT INTO public.investments
    SELECT r.* FROM jsonb_populate_recordset(NULL::public.investments, v_rows) AS r;

  ELSIF p_entity = 'investment_transactions' THEN
    INSERT INTO public.investment_transactions
    SELECT r.* FROM jsonb_populate_recordset(NULL::public.investment_transactions, v_rows) AS r;

  ELSIF p_entity = 'recurring_transactions' THEN
    -- The odd one out: user_id here is TEXT referencing
    -- user_profiles(clerk_user_id), not users(id). The uuid written above would
    -- be the wrong shape AND the wrong identity, so overwrite it again.
    v_clerk := public.requesting_clerk_id();
    IF v_clerk IS NULL THEN
      RAISE EXCEPTION 'clerk_identity_unknown: recurring templates are keyed by sign-in identity and this session has none'
        USING ERRCODE = '42501';
    END IF;
    SELECT jsonb_agg(e || jsonb_build_object('user_id', v_clerk))
      INTO v_rows
      FROM jsonb_array_elements(v_rows) AS e;
    INSERT INTO public.recurring_transactions
    SELECT r.* FROM jsonb_populate_recordset(NULL::public.recurring_transactions, v_rows) AS r;

  ELSIF p_entity = 'notifications' THEN
    INSERT INTO public.notifications
    SELECT r.* FROM jsonb_populate_recordset(NULL::public.notifications, v_rows) AS r;

  ELSIF p_entity = 'dashboard_layouts' THEN
    INSERT INTO public.dashboard_layouts
    SELECT r.* FROM jsonb_populate_recordset(NULL::public.dashboard_layouts, v_rows) AS r;

  ELSIF p_entity = 'widget_preferences' THEN
    INSERT INTO public.widget_preferences
    SELECT r.* FROM jsonb_populate_recordset(NULL::public.widget_preferences, v_rows) AS r;

  ELSIF p_entity = 'suggestion_dismissals' THEN
    INSERT INTO public.suggestion_dismissals
    SELECT r.* FROM jsonb_populate_recordset(NULL::public.suggestion_dismissals, v_rows) AS r;

  ELSIF p_entity = 'custom_reports' THEN
    INSERT INTO public.custom_reports
    SELECT r.* FROM jsonb_populate_recordset(NULL::public.custom_reports, v_rows) AS r;

  ELSIF p_entity = 'forecast_adjustments' THEN
    -- category_id was already rewritten on the client by remapBackupIds — a
    -- plain uuid column, the remapper's own simplest case, which is the whole
    -- reason this table is relational rather than a jsonb keyed by ids. The
    -- generic re-owning arm above is exactly right for it.
    INSERT INTO public.forecast_adjustments
    SELECT r.* FROM jsonb_populate_recordset(NULL::public.forecast_adjustments, v_rows) AS r;

  ELSE
    RAISE EXCEPTION 'restore_entity_unknown: "%" is not something this backup format carries', p_entity
      USING ERRCODE = '22023';
  END IF;

  GET DIAGNOSTICS v_n = ROW_COUNT;
  RETURN v_n;
END;
$$;
