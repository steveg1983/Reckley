-- Trades and past prices travel in a backup, and go when everything goes.
--
-- A backup carried `investments` (the holding rows) and neither
-- `investment_events` (every buy, sale, reinvested dividend and split) nor
-- `investment_prices` (what each share was worth on each day). Restoring one
-- put the holdings back with no history behind them.
--
-- TWO FUNCTIONS, EACH ITS LATEST BODY PLUS WHAT IS MARKED:
--
--  * restore_user_chunk (from 20261204090000) gains a branch for each table.
--  * wipe_user_financial_data (from 20261130120000) also deletes the past
--    prices. Trades hang off an account and always went with it; prices hang
--    off nothing but the login, so "delete all my data" left them behind.
--
-- No table, row, grant or policy is touched. CREATE OR REPLACE keeps each
-- function's grants, and both signatures are unchanged.
--
-- APPLY BEFORE THE CODE SHIPS. The new app sends both tables in a restore, and
-- a database without this file refuses them by name part way through. The old
-- app is unaffected by it.
--
-- Proof: scripts/local-db/backup-investment-history.test.sql, as the
-- `authenticated` role.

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
                    - 'external_transaction_id' - 'external_provider'
                    - 'import_run_id')  -- ADDED by 20261204090000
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

  ELSIF p_entity = 'expected_items' THEN
    -- account_id, counterpart_account_id and category_id were rewritten on the
    -- client by remapBackupIds (plain uuid columns). Added by 20261202180000.
    INSERT INTO public.expected_items
    SELECT r.* FROM jsonb_populate_recordset(NULL::public.expected_items, v_rows) AS r;

  ELSIF p_entity = 'expected_item_says' THEN
    -- account_id and expected_item_id remapped the same way; pattern_subject
    -- holds no id. Restored after expected_items. Added by 20261202180000.
    INSERT INTO public.expected_item_says
    SELECT r.* FROM jsonb_populate_recordset(NULL::public.expected_item_says, v_rows) AS r;

  ELSIF p_entity = 'investment_events' THEN
    -- account_id was remapped on the client; symbol and source_ref are not ids
    -- of rows in the file. Restored after accounts. Added by 20261227120000.
    INSERT INTO public.investment_events
    SELECT r.* FROM jsonb_populate_recordset(NULL::public.investment_events, v_rows) AS r;

  ELSIF p_entity = 'investment_prices' THEN
    -- The file wins over a price already held for that share and day. A login
    -- erased before 20261227120000 still holds its old prices, and counts as
    -- empty: without this its own backup would be refused by the unique key.
    -- Added by 20261227120000.
    INSERT INTO public.investment_prices
    SELECT r.* FROM jsonb_populate_recordset(NULL::public.investment_prices, v_rows) AS r
    ON CONFLICT (user_id, symbol, price_date) DO UPDATE
      SET price = EXCLUDED.price,
          currency = EXCLUDED.currency,
          source = EXCLUDED.source,
          created_at = EXCLUDED.created_at,
          updated_at = EXCLUDED.updated_at;

  ELSE
    RAISE EXCEPTION 'restore_entity_unknown: "%" is not something this backup format carries', p_entity
      USING ERRCODE = '22023';
  END IF;

  GET DIAGNOSTICS v_n = ROW_COUNT;
  RETURN v_n;
END;
$$;

CREATE OR REPLACE FUNCTION public.wipe_user_financial_data(p_confirm text, p_user_id uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
DECLARE
  v_owner  uuid;
  v_counts jsonb := '{}'::jsonb;
  v_n      bigint;
  v_row    record;
BEGIN
  IF p_confirm IS DISTINCT FROM 'DELETE EVERYTHING' THEN
    RAISE EXCEPTION 'wipe_not_confirmed: this erases every account, transaction, budget and goal in this login — the caller must pass the exact confirmation phrase'
      USING ERRCODE = 'P0001';
  END IF;

  v_owner := COALESCE(p_user_id, public.requesting_user_id());
  IF v_owner IS NULL THEN
    RAISE EXCEPTION 'owner_unknown: could not establish which account to clear'
      USING ERRCODE = '42501';
  END IF;

  -- Erasing is not editing (20261130120000). An account whose plan has ended
  -- is read-only, and the trigger that makes it so stands aside for this
  -- function alone, for the length of this transaction: a person can always
  -- clear their own ledger, whatever they are or are not paying.
  PERFORM set_config('reckley.erasing', 'on', true);

  -- Per-row audit BEFORE deleting, while the rows still exist to describe.
  FOR v_row IN SELECT * FROM public.transactions WHERE user_id = v_owner LOOP
    PERFORM public.write_financial_audit(
      v_owner, 'transaction', v_row.id, 'delete', to_jsonb(v_row), NULL);
  END LOOP;

  FOR v_row IN SELECT * FROM public.accounts WHERE user_id = v_owner LOOP
    PERFORM public.write_financial_audit(
      v_owner, 'account', v_row.id, 'delete', to_jsonb(v_row), NULL);
  END LOOP;

  -- Accounts first: categories and transactions follow by cascade.
  DELETE FROM public.accounts WHERE user_id = v_owner;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  v_counts := v_counts || jsonb_build_object('accounts', v_n);

  DELETE FROM public.transactions WHERE user_id = v_owner;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  v_counts := v_counts || jsonb_build_object('transactions', v_n);

  DELETE FROM public.categories WHERE user_id = v_owner;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  v_counts := v_counts || jsonb_build_object('categories', v_n);

  DELETE FROM public.budgets WHERE user_id = v_owner;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  v_counts := v_counts || jsonb_build_object('budgets', v_n);

  DELETE FROM public.goals WHERE user_id = v_owner;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  v_counts := v_counts || jsonb_build_object('goals', v_n);

  DELETE FROM public.investments WHERE user_id = v_owner;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  v_counts := v_counts || jsonb_build_object('investments', v_n);

  -- COUNTED, unlike the four below it, and the line between them is what the
  -- row IS rather than which table it sits in. A dismissal, a layout and a
  -- widget setting are all records of how somebody has arranged the app; a
  -- custom report is something they WROTE. A wipe that reported six numbers and
  -- silently took a year of composed reports with them would be under-reporting
  -- the loss in the one place a person is looking for its size.
  --
  -- It is also what the local edition already answers: `wipe_user_financial_data`
  -- in the crate returns a `custom_reports` count, and `npm run test:local-verbs`
  -- compares the two answers key for key. Leaving it uncounted here made five
  -- wipe specs fail with "row.custom_reports: 0 vs (absent)" — a divergence
  -- nobody had declared and nobody wanted.
  DELETE FROM public.custom_reports WHERE user_id = v_owner;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  v_counts := v_counts || jsonb_build_object('custom_reports', v_n);

  -- Past prices belong to no account, so nothing above takes them. Trades need
  -- no line: they go with their account. Uncounted, with the rest below, so
  -- both engines still answer with the same keys. Added by 20261227120000.
  DELETE FROM public.investment_prices     WHERE user_id = v_owner;
  DELETE FROM public.suggestion_dismissals WHERE user_id = v_owner;
  -- Uncounted, WITH the dismissals rather than with the counted reports,
  -- and the line the reports migration drew is why: an adjustment is a
  -- JUDGMENT about how the ledger is read ("this one-off is not my typical
  -- month"), not work the person authored. The local crate's wipe puts it
  -- in the same uncounted loop, so `npm run test:local-verbs` sees the two
  -- engines answer with the same keys.
  DELETE FROM public.forecast_adjustments  WHERE user_id = v_owner;
  DELETE FROM public.dashboard_layouts     WHERE user_id = v_owner;
  DELETE FROM public.widget_preferences    WHERE user_id = v_owner;
  DELETE FROM public.notifications         WHERE user_id = v_owner;

  RETURN v_counts;
END;
$function$;
