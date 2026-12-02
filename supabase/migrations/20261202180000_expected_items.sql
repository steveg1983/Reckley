-- WHAT IS EXPECTED, AS STORED: ITEMS MADE BY HAND, AND THE OWNER'S SAY ABOUT
-- ONE OCCURRENCE. ADDITIVE: two new tables, their policies and guards, and a
-- restore that knows them. No existing row, column or constraint changes.
--
-- Owner's rulings, 1-2 Dec 2026: "A prediction is never a transaction." An
-- expected item is not in `transactions`, not in any balance, cannot be
-- ticked or reconciled, and never appears in reconcile. Nothing dated after
-- today can change today's real balance.
--
-- ── expected_items ──────────────────────────────────────────────────────────
-- "The date decides": a form given a date after today saves one of these, not
-- a transaction. Account, description, an amount in PENNIES (a positive
-- magnitude) and its direction, an optional category, the first date, how it
-- repeats and when it ends; optionally the other account, which makes it an
-- expected transfer shown in both registers. Which occurrences a real row has
-- met is derived at read time by the app (utils/expectedItems) and never
-- stored, so no column here can drift from the ledger.
--
-- ── expected_item_says ──────────────────────────────────────────────────────
-- Skip this one, change this one's amount, or put back one that was dropped,
-- about ONE occurrence. Either of a confirmed recurring pattern (its key
-- without the account prefix, in `pattern_subject`, with the account in its
-- own column so a restore can remap it) or of a hand-made item
-- (`expected_item_id`). Exactly one of the two, by CHECK.
--
-- ── WHAT GOES WITH WHAT ─────────────────────────────────────────────────────
-- * An account deleted: its items (either side) and its says go with it.
--   Composite foreign keys on (account, owner), as every other account
--   reference since 20260808170000, so no row can name another login's account.
-- * A hand-made item deleted: its says go with it.
-- * A category deleted: the item stays, uncategorised (SET NULL). The category
--   reference is a plain key, as forecast_adjustments' is: categories carry no
--   (id, user_id) anchor to make it composite.
-- * The account erased (wipe_user_financial_data): the wipe deletes the
--   accounts first, and both tables follow by cascade. The wipe is NOT
--   redefined here; the two are uncounted, with the dismissals.
-- * A person deleted: user_id cascades.
--
-- ── THE PLAN GUARD ──────────────────────────────────────────────────────────
-- An account with no plan is read-only (20261130120000): both tables take the
-- same statement trigger as the fifteen ledger tables, so a write is refused
-- aloud as `plan_required`, and the wipe's erasing flag lets a lapsed account
-- still clear them.
--
-- ── THE RESTORE ─────────────────────────────────────────────────────────────
-- restore_user_chunk is copied exactly from 20261202120000 (the newest that
-- defines it) with two branches added before the ELSE. Guarded: the copy is
-- refused if the live function is not that one.
--
-- Apply with `npm run db:migrate` from the worktree (supabase/migrations/README.md).

DO $$
BEGIN
  IF to_regprocedure('public.requesting_user_id()') IS NULL THEN
    RAISE EXCEPTION 'wrong_base_missing_requesting_user_id: owner-only policies cannot be expressed on this database.'
      USING ERRCODE = 'P0001',
            HINT = 'Apply the migrations in order with `npm run db:migrate`.';
  END IF;
  IF to_regprocedure('public.refuse_write_without_plan()') IS NULL THEN
    RAISE EXCEPTION 'wrong_base_missing_plan_guard: 20261130120000 has not been applied.'
      USING ERRCODE = 'P0001',
            HINT = 'Apply the migrations in order with `npm run db:migrate`.';
  END IF;
  IF to_regclass('public.expected_items') IS NOT NULL OR to_regclass('public.expected_item_says') IS NOT NULL THEN
    RAISE EXCEPTION 'expected_items_already_exists: this migration has already been applied and must not run twice.'
      USING ERRCODE = 'P0001',
            HINT = 'If something needs changing, write a new migration for it.';
  END IF;
  IF to_regprocedure('public.restore_user_chunk(text, jsonb, uuid)') IS NULL
     OR pg_catalog.strpos(pg_catalog.pg_get_functiondef(to_regprocedure('public.restore_user_chunk(text, jsonb, uuid)')), 'reckley.restoring') = 0 THEN
    RAISE EXCEPTION 'wrong_base_restore_user_chunk: the live restore_user_chunk is not the one 20261202120000 defines.'
      USING ERRCODE = 'P0001',
            HINT = 'Apply 20261202120000 first, with `npm run db:migrate`.';
  END IF;
END
$$;

-- ── The items ───────────────────────────────────────────────────────────────

CREATE TABLE public.expected_items (
  id                     uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id                uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  account_id             uuid NOT NULL,
  -- Set for an expected transfer: the other account.
  counterpart_account_id uuid,
  description            text NOT NULL CHECK (char_length(btrim(description)) BETWEEN 1 AND 500),
  -- Pennies, a positive magnitude; `direction` says which way it moves in
  -- account_id. Bounded like every per-row amount in the local schema.
  amount_minor           bigint NOT NULL CHECK (amount_minor > 0 AND amount_minor <= 100000000000),
  direction              text NOT NULL CHECK (direction IN ('in', 'out')),
  category_id            uuid REFERENCES public.categories(id) ON DELETE SET NULL,
  first_date             date NOT NULL,
  repeats                text NOT NULL DEFAULT 'none'
                         CHECK (repeats IN ('none', 'weekly', 'fortnightly', 'four-weekly', 'monthly', 'quarterly', 'yearly')),
  ends_on                date,
  -- Nullable for restore_user_chunk's reason (custom_reports, 20260812140000):
  -- a file whose rows lack a timestamp must still restore.
  created_at             timestamptz DEFAULT now(),
  updated_at             timestamptz DEFAULT now(),
  CONSTRAINT expected_items_two_accounts CHECK (counterpart_account_id IS NULL OR counterpart_account_id <> account_id),
  CONSTRAINT expected_items_end_follows_start CHECK (ends_on IS NULL OR (repeats <> 'none' AND ends_on >= first_date)),
  CONSTRAINT expected_items_account_id_user_fkey FOREIGN KEY (account_id, user_id)
    REFERENCES public.accounts (id, user_id) ON DELETE CASCADE,
  CONSTRAINT expected_items_counterpart_account_id_user_fkey FOREIGN KEY (counterpart_account_id, user_id)
    REFERENCES public.accounts (id, user_id) ON DELETE CASCADE,
  -- The anchor a say's composite key needs, as accounts_id_user_unique is.
  CONSTRAINT expected_items_id_user_unique UNIQUE (id, user_id)
);

CREATE INDEX idx_expected_items_user ON public.expected_items (user_id);

COMMENT ON TABLE public.expected_items IS
  'Expected items made by hand (owner, 2 Dec 2026: a form given a date after today saves one of these, never a transaction). Never in a balance, never reconciled; which occurrences a real row has met is derived by the app at read time. Created by 20261202180000.';

-- ── The says ────────────────────────────────────────────────────────────────

CREATE TABLE public.expected_item_says (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id          uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  account_id       uuid NOT NULL,
  -- A confirmed pattern's key without its account prefix…
  pattern_subject  text CHECK (pattern_subject IS NULL OR char_length(pattern_subject) BETWEEN 1 AND 1000),
  -- …or a hand-made item. Exactly one of the two.
  expected_item_id uuid,
  occurrence_date  date NOT NULL,
  say              text NOT NULL CHECK (say IN ('skip', 'amount', 'keep')),
  -- Pennies, for an `amount` say only.
  amount_minor     bigint CHECK (amount_minor IS NULL OR (amount_minor > 0 AND amount_minor <= 100000000000)),
  created_at       timestamptz DEFAULT now(),
  updated_at       timestamptz DEFAULT now(),
  CONSTRAINT expected_item_says_one_subject CHECK ((pattern_subject IS NULL) <> (expected_item_id IS NULL)),
  CONSTRAINT expected_item_says_amount_for_amount CHECK ((say = 'amount') = (amount_minor IS NOT NULL)),
  CONSTRAINT expected_item_says_account_id_user_fkey FOREIGN KEY (account_id, user_id)
    REFERENCES public.accounts (id, user_id) ON DELETE CASCADE,
  CONSTRAINT expected_item_says_item_user_fkey FOREIGN KEY (expected_item_id, user_id)
    REFERENCES public.expected_items (id, user_id) ON DELETE CASCADE,
  -- One say per occurrence. NULLs are distinct, so each constraint binds only
  -- the rows of its own kind: the pattern says by the first, the item says by
  -- the second. Both are the targets the app's upsert names.
  CONSTRAINT expected_item_says_one_per_pattern_occurrence UNIQUE (user_id, account_id, pattern_subject, occurrence_date),
  CONSTRAINT expected_item_says_one_per_item_occurrence UNIQUE (user_id, expected_item_id, occurrence_date)
);

CREATE INDEX idx_expected_item_says_user ON public.expected_item_says (user_id);

COMMENT ON TABLE public.expected_item_says IS
  'The owner''s say about ONE expected occurrence: skip it, change its amount, or keep one that was dropped. About a confirmed pattern (pattern_subject + account_id) or a hand-made item (expected_item_id). Created by 20261202180000.';

CREATE TRIGGER update_expected_items_updated_at
  BEFORE UPDATE ON public.expected_items
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

CREATE TRIGGER update_expected_item_says_updated_at
  BEFORE UPDATE ON public.expected_item_says
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- ── Row security: the owner, and nobody else ────────────────────────────────
ALTER TABLE public.expected_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.expected_item_says ENABLE ROW LEVEL SECURITY;

CREATE POLICY expected_items_select_own ON public.expected_items
  FOR SELECT TO authenticated USING (user_id = public.requesting_user_id());
CREATE POLICY expected_items_insert_own ON public.expected_items
  FOR INSERT TO authenticated WITH CHECK (user_id = public.requesting_user_id());
CREATE POLICY expected_items_update_own ON public.expected_items
  FOR UPDATE TO authenticated
  USING (user_id = public.requesting_user_id())
  WITH CHECK (user_id = public.requesting_user_id());
CREATE POLICY expected_items_delete_own ON public.expected_items
  FOR DELETE TO authenticated USING (user_id = public.requesting_user_id());

CREATE POLICY expected_item_says_select_own ON public.expected_item_says
  FOR SELECT TO authenticated USING (user_id = public.requesting_user_id());
CREATE POLICY expected_item_says_insert_own ON public.expected_item_says
  FOR INSERT TO authenticated WITH CHECK (user_id = public.requesting_user_id());
CREATE POLICY expected_item_says_update_own ON public.expected_item_says
  FOR UPDATE TO authenticated
  USING (user_id = public.requesting_user_id())
  WITH CHECK (user_id = public.requesting_user_id());
CREATE POLICY expected_item_says_delete_own ON public.expected_item_says
  FOR DELETE TO authenticated USING (user_id = public.requesting_user_id());

-- Naming anon explicitly: REVOKE FROM PUBLIC alone does not remove Supabase's
-- named default grant to anon (the 20260725120000 trap).
REVOKE ALL ON TABLE public.expected_items, public.expected_item_says FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.expected_items, public.expected_item_says TO authenticated;
GRANT ALL ON TABLE public.expected_items, public.expected_item_says TO service_role;

-- ── An account with no plan is read-only (20261130120000) ───────────────────
CREATE TRIGGER expected_items_need_a_plan
  BEFORE INSERT OR UPDATE OR DELETE ON public.expected_items
  FOR EACH STATEMENT EXECUTE FUNCTION public.refuse_write_without_plan();

CREATE TRIGGER expected_item_says_need_a_plan
  BEFORE INSERT OR UPDATE OR DELETE ON public.expected_item_says
  FOR EACH STATEMENT EXECUTE FUNCTION public.refuse_write_without_plan();

-- ── The restore learns about both ───────────────────────────────────────────
-- Copied exactly from 20261202120000_transactions_not_dated_after_today.sql,
-- with TWO branches added immediately before the ELSE. Grants and the comment
-- are untouched by CREATE OR REPLACE.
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

  ELSE
    RAISE EXCEPTION 'restore_entity_unknown: "%" is not something this backup format carries', p_entity
      USING ERRCODE = '22023';
  END IF;

  GET DIAGNOSTICS v_n = ROW_COUNT;
  RETURN v_n;
END;
$$;
