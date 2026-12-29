-- ============================================================================
-- MERGING A CATEGORY GROUP, and what a merge used to leave behind
-- ============================================================================
-- Apply with `npm run db:migrate` (supabase/migrations/README.md, rule 1).
-- Safe before the matching client: merge_categories keeps its signature and
-- every key it returned; merge_category_group is new.
--
-- TWO THINGS A MERGE LOST. merge_categories (20260805214322) moved five kinds
-- of reference. Two tables have learned to name a category since, and it was
-- never told: expected_items.category_id was set to NULL by its foreign key
-- when the source went, and a forecast_adjustments row was deleted by its
-- cascade. Both move now, and the closing check asks about both.
--
-- FORECAST FIGURES: a category holds one at most. When both sides have one the
-- category that STAYS keeps its own and the other goes. When only the source
-- has one, it moves. No screen has set one since August 2026.
--
-- A GROUP is merged from a PLAN the person has looked at: for every category
-- inside it, either the one it joins or "move it across as it is", plus the
-- budgets they chose not to keep. The plan must name
-- every category in the group, once: a category added in another window since
-- the plan was drawn refuses the whole merge, because nobody was asked about
-- it. Then, in one transaction: the unwanted budgets go, each join
-- is an ordinary merge_categories with all of its refusals, the rest move
-- under the other group, what was filed on the group itself follows, and the
-- empty group is removed.
--
-- absorb_category is the shared half: move every reference, prove nothing is
-- left, delete, audit. It is INVOKER and the owner's rows are guarded by RLS,
-- so being callable gives nobody a write they did not already have.
-- ============================================================================

BEGIN;

CREATE OR REPLACE FUNCTION public.absorb_category(
  p_source_id uuid,
  p_target_id uuid,
  p_owner uuid
)
RETURNS jsonb
LANGUAGE plpgsql SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_source public.categories;
  v_target public.categories;
  v_owner  uuid := p_owner;
  v_old_txn       public.transactions;
  v_new_txn       public.transactions;
  v_parent        public.transactions;
  v_old_budget    public.budgets;
  v_new_budget    public.budgets;
  v_old_recurring public.recurring_transactions;
  v_new_recurring public.recurring_transactions;
  v_before_splits jsonb;
  v_after_splits  jsonb;
  v_lines_moved      integer;
  v_transactions     integer := 0;
  v_split_lines      integer := 0;
  v_split_parents    integer := 0;
  v_budgets          integer := 0;
  v_recurring        integer := 0;
  v_expected         integer := 0;
  v_forecasts        integer := 0;
BEGIN
  SELECT * INTO v_source FROM public.categories
   WHERE id = p_source_id AND user_id = v_owner;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'category_not_found' USING ERRCODE = 'P0002',
      HINT = 'The category being merged away no longer exists, or is not yours.';
  END IF;
  SELECT * INTO v_target FROM public.categories
   WHERE id = p_target_id AND user_id = v_owner AND id <> p_source_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'category_not_found' USING ERRCODE = 'P0002',
      HINT = 'The category being merged into no longer exists, or is not yours.';
  END IF;

  -- ── 1. Whole transactions ────────────────────────────────────────────────
  -- Both reference columns move together. The CASE on `category` matters for a
  -- SPLIT parent reached through the uuid column: its category is blank BY
  -- DESIGN, and protect_split_transaction_fields (20260713100000) rejects any
  -- update that gives a split parent a category — leaving the blank alone is
  -- what lets that row's category_id move without tripping the guard.
  FOR v_old_txn IN
    SELECT * FROM public.transactions
     WHERE user_id = v_owner
       AND (category = v_source.id::text OR category_id = v_source.id)
     ORDER BY id     -- concurrent calls walk the rows the same way
     FOR UPDATE
  LOOP
    UPDATE public.transactions
       SET category    = CASE WHEN category = v_source.id::text
                              THEN v_target.id::text ELSE category END,
           category_id = CASE WHEN category_id = v_source.id
                              THEN v_target.id ELSE category_id END,
           updated_at  = now()
     WHERE id = v_old_txn.id
    RETURNING * INTO v_new_txn;

    PERFORM public.write_financial_audit(
      v_owner, 'transaction', v_new_txn.id, 'update',
      to_jsonb(v_old_txn), to_jsonb(v_new_txn)
    );

    v_transactions := v_transactions + 1;
  END LOOP;

  -- ── 2. Split lines, audited on their parent ──────────────────────────────
  -- The parent is locked (not just read) so a concurrent set_transaction_splits
  -- cannot rewrite the line set between the two snapshots. Amounts are
  -- untouched, so the sum invariant the splits schema enforces still holds and
  -- no balance moves. Two lines of the same parent landing on the SAME target
  -- category is left as two lines: their memos and their history are the
  -- user's, and silently adding them together would destroy both.
  FOR v_parent IN
    SELECT t.* FROM public.transactions t
     WHERE t.user_id = v_owner
       AND t.id IN (
         SELECT s.transaction_id FROM public.transaction_splits s
          WHERE s.user_id = v_owner AND s.category = v_source.id::text
       )
     ORDER BY t.id
     FOR UPDATE
  LOOP
    SELECT COALESCE(jsonb_agg(to_jsonb(s) ORDER BY s.sort_order), '[]'::jsonb)
      INTO v_before_splits
      FROM public.transaction_splits s
     WHERE s.transaction_id = v_parent.id;

    UPDATE public.transaction_splits
       SET category = v_target.id::text,
           updated_at = now()
     WHERE transaction_id = v_parent.id
       AND category = v_source.id::text;
    GET DIAGNOSTICS v_lines_moved = ROW_COUNT;

    -- A parent whose lines moved on under us between the lookup and the lock
    -- gets no write and no audit entry — the same "no write, no audit noise"
    -- rule clear_transfer_links follows, and it keeps the returned counts true.
    IF v_lines_moved > 0 THEN
      SELECT COALESCE(jsonb_agg(to_jsonb(s) ORDER BY s.sort_order), '[]'::jsonb)
        INTO v_after_splits
        FROM public.transaction_splits s
       WHERE s.transaction_id = v_parent.id;

      PERFORM public.write_financial_audit(
        v_owner, 'transaction', v_parent.id, 'update',
        to_jsonb(v_parent) || jsonb_build_object('splits', v_before_splits),
        to_jsonb(v_parent) || jsonb_build_object('splits', v_after_splits)
      );

      v_split_lines   := v_split_lines + v_lines_moved;
      v_split_parents := v_split_parents + 1;
    END IF;
  END LOOP;

  -- ── 3. Budgets ───────────────────────────────────────────────────────────
  -- The surface the delete-and-reassign dialog never moved. Audited like the
  -- rest: budgets have no other audited write path today, and this one is not
  -- going to be the first silent change to what a budget measures.
  FOR v_old_budget IN
    SELECT * FROM public.budgets
     WHERE user_id = v_owner
       AND (category = v_source.id::text OR category_id = v_source.id)
     ORDER BY id
     FOR UPDATE
  LOOP
    UPDATE public.budgets
       SET category    = CASE WHEN category = v_source.id::text
                              THEN v_target.id::text ELSE category END,
           category_id = CASE WHEN category_id = v_source.id
                              THEN v_target.id ELSE category_id END,
           updated_at  = now()
     WHERE id = v_old_budget.id
    RETURNING * INTO v_new_budget;

    PERFORM public.write_financial_audit(
      v_owner, 'budget', v_new_budget.id, 'update',
      to_jsonb(v_old_budget), to_jsonb(v_new_budget)
    );

    v_budgets := v_budgets + 1;
  END LOOP;

  -- ── 4. Recurring templates ───────────────────────────────────────────────
  -- recurring_transactions.user_id is the CLERK id (text), not the uuid every
  -- other table here uses, so these rows cannot be scoped by v_owner. They do
  -- not need to be: a category id is a globally unique uuid, so matching on it
  -- can only reach this owner's templates — the same reasoning
  -- delete_unused_categories (20260708160000) relies on. RLS
  -- (requesting_clerk_id) is the second lock.
  FOR v_old_recurring IN
    SELECT * FROM public.recurring_transactions
     WHERE category = v_source.id::text
     ORDER BY id
     FOR UPDATE
  LOOP
    UPDATE public.recurring_transactions
       SET category = v_target.id::text,
           updated_at = now()
     WHERE id = v_old_recurring.id
    RETURNING * INTO v_new_recurring;

    PERFORM public.write_financial_audit(
      v_owner, 'recurring_transaction', v_new_recurring.id, 'update',
      to_jsonb(v_old_recurring), to_jsonb(v_new_recurring)
    );

    v_recurring := v_recurring + 1;
  END LOOP;

  -- ── 5. Expected items ────────────────────────────────────────────────────
  -- Not audited, as no write to them is: a prediction is not the ledger.
  UPDATE public.expected_items
     SET category_id = v_target.id, updated_at = now()
   WHERE user_id = v_owner AND category_id = v_source.id;
  GET DIAGNOSTICS v_expected = ROW_COUNT;

  -- ── 6. The forecast figure ───────────────────────────────────────────────
  -- One a category at most (forecast_adjustments_one_per_category), so the
  -- category that stays keeps its own.
  DELETE FROM public.forecast_adjustments s
   WHERE s.user_id = v_owner AND s.category_id = v_source.id
     AND EXISTS (SELECT 1 FROM public.forecast_adjustments t
                  WHERE t.user_id = v_owner AND t.category_id = v_target.id);
  UPDATE public.forecast_adjustments
     SET category_id = v_target.id, updated_at = now()
   WHERE user_id = v_owner AND category_id = v_source.id;
  GET DIAGNOSTICS v_forecasts = ROW_COUNT;

  -- ── 7. Nothing may still point at the source ─────────────────────────────
  -- Checked rather than assumed: a reference this function has not been taught
  -- about must fail the merge, not be orphaned by it. The raise rolls back
  -- every move above, so "nothing has been changed" is literally true.
  IF EXISTS (
       SELECT 1 FROM public.transactions
        WHERE user_id = v_owner
          AND (category = v_source.id::text OR category_id = v_source.id))
     OR EXISTS (
       SELECT 1 FROM public.transaction_splits
        WHERE user_id = v_owner AND category = v_source.id::text)
     OR EXISTS (
       SELECT 1 FROM public.budgets
        WHERE user_id = v_owner
          AND (category = v_source.id::text OR category_id = v_source.id))
     OR EXISTS (
       SELECT 1 FROM public.recurring_transactions
        WHERE category = v_source.id::text)
     OR EXISTS (
       SELECT 1 FROM public.expected_items WHERE category_id = v_source.id)
     OR EXISTS (
       SELECT 1 FROM public.forecast_adjustments WHERE category_id = v_source.id)
     OR EXISTS (
       SELECT 1 FROM public.categories WHERE parent_id = v_source.id)
  THEN
    RAISE EXCEPTION 'merge_left_references: something still refers to "%" after the move, so nothing has been changed', v_source.name
      USING ERRCODE = 'P0001';
  END IF;

  -- ── 8. The source goes ───────────────────────────────────────────────────
  -- A hard delete, because that is what deleting a category already does.
  DELETE FROM public.categories
   WHERE id = v_source.id AND user_id = v_owner;

  PERFORM public.write_financial_audit(
    v_owner, 'category', v_source.id, 'delete', to_jsonb(v_source), NULL
  );

  RETURN jsonb_build_object(
    'source_id',            v_source.id,
    'target_id',            v_target.id,
    'transactions',         v_transactions,
    'split_lines',          v_split_lines,
    'split_transactions',   v_split_parents,
    'budgets',              v_budgets,
    'recurring',            v_recurring,
    'expected_items',       v_expected,
    'forecast_adjustments', v_forecasts
  );
END;
$$;

COMMENT ON FUNCTION public.absorb_category(uuid, uuid, uuid) IS
  'The shared half of merge_categories and merge_category_group: moves every reference from one category to another, proves nothing is left, deletes the source and audits each row. Judges nothing about whether the two SHOULD be joined; its callers do.';

-- ── merge_categories: the same refusals, the shared move ────────────────────
CREATE OR REPLACE FUNCTION public.merge_categories(
  p_source_id uuid,
  p_target_id uuid,
  p_user_id uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_source public.categories;
  v_target public.categories;
  v_owner  uuid;
BEGIN
  IF p_source_id IS NULL OR p_target_id IS NULL THEN
    RAISE EXCEPTION 'merge_needs_two_categories: a merge needs the category to merge away and the category to merge it into'
      USING ERRCODE = '22023';
  END IF;
  IF p_source_id = p_target_id THEN
    RAISE EXCEPTION 'merge_source_is_target: a category cannot be merged into itself'
      USING ERRCODE = '22023';
  END IF;

  -- Lock both rows up front, in id order, so concurrent merges take them the
  -- same way round (and a merge cannot race the deletion of its own target).
  PERFORM 1 FROM public.categories
   WHERE id IN (p_source_id, p_target_id)
     AND (p_user_id IS NULL OR user_id = p_user_id)
   ORDER BY id
   FOR UPDATE;

  SELECT * INTO v_source FROM public.categories
   WHERE id = p_source_id AND (p_user_id IS NULL OR user_id = p_user_id);
  IF NOT FOUND THEN
    RAISE EXCEPTION 'category_not_found' USING ERRCODE = 'P0002',
      HINT = 'The category being merged away no longer exists, or is not yours.';
  END IF;

  SELECT * INTO v_target FROM public.categories
   WHERE id = p_target_id AND (p_user_id IS NULL OR user_id = p_user_id);
  IF NOT FOUND THEN
    RAISE EXCEPTION 'category_not_found' USING ERRCODE = 'P0002',
      HINT = 'The category being merged into no longer exists, or is not yours.';
  END IF;

  v_owner := v_source.user_id;
  IF v_target.user_id <> v_owner THEN
    RAISE EXCEPTION 'categories belong to different users' USING ERRCODE = '28000';
  END IF;

  -- ── What may not be merged AWAY ──────────────────────────────────────────
  IF v_source.level = 'type' THEN
    RAISE EXCEPTION 'merge_source_is_type_root: "%" is a top-level heading, not a category things are filed under', v_source.name
      USING ERRCODE = 'P0001';
  END IF;
  IF v_source.is_transfer_category IS TRUE THEN
    RAISE EXCEPTION 'merge_source_is_transfer_category: transfer categories are managed automatically from their account — close the account instead'
      USING ERRCODE = 'P0001';
  END IF;
  -- Revaluation leaves and anything else the app files under by itself: the
  -- code resolves these by flag, so merging one away would break a write path,
  -- not just a report.
  IF v_source.is_revaluation_category IS TRUE OR v_source.is_system IS TRUE THEN
    RAISE EXCEPTION 'merge_source_is_system_category: "%" is a built-in category the app files transactions under automatically, so it cannot be merged away', v_source.name
      USING ERRCODE = 'P0001';
  END IF;
  -- The import's Unassigned bucket means "NOT categorised" (20260724100000).
  -- Merging it into a real category would file every unreviewed row as
  -- something the user never chose — the exact guess that flag exists to stop.
  IF v_source.is_unassigned_bucket IS TRUE THEN
    RAISE EXCEPTION 'merge_source_is_unassigned_bucket: rows in "%" are not categorised at all — file them from the review band rather than merging the whole bucket into a real category', v_source.name
      USING ERRCODE = 'P0001';
  END IF;
  -- A category with children is a GROUP. merge_category_group below joins two
  -- of those, because what is inside has to be answered for as well.
  IF EXISTS (SELECT 1 FROM public.categories WHERE parent_id = p_source_id) THEN
    RAISE EXCEPTION 'merge_source_has_children: "%" has categories inside it. Merge it into another group, or merge the categories inside it one at a time', v_source.name
      USING ERRCODE = 'P0001';
  END IF;

  -- ── What may not be merged INTO ──────────────────────────────────────────
  IF v_target.level = 'type' THEN
    RAISE EXCEPTION 'merge_target_is_type_root: "%" is a top-level heading — nothing is filed against one', v_target.name
      USING ERRCODE = 'P0001';
  END IF;
  IF v_target.is_transfer_category IS TRUE THEN
    RAISE EXCEPTION 'merge_target_is_transfer_category: "%" belongs to an account''s transfer bookkeeping — filing ordinary transactions there would invent transfers that never happened', v_target.name
      USING ERRCODE = 'P0001';
  END IF;
  IF v_target.is_unassigned_bucket IS TRUE THEN
    RAISE EXCEPTION 'merge_target_is_unassigned_bucket: "%" means "not categorised" — merging into it would un-file transactions that are already filed', v_target.name
      USING ERRCODE = 'P0001';
  END IF;
  IF v_target.is_active IS FALSE THEN
    RAISE EXCEPTION 'merge_target_inactive: "%" is hidden, so nothing can be filed under it — pick a category that is in use', v_target.name
      USING ERRCODE = 'P0001';
  END IF;
  IF EXISTS (SELECT 1 FROM public.categories WHERE parent_id = p_target_id) THEN
    RAISE EXCEPTION 'merge_target_is_group: "%" is a group, and transactions belong to a category inside it — pick one of its detail categories', v_target.name
      USING ERRCODE = 'P0001';
  END IF;

  -- ── Direction ────────────────────────────────────────────────────────────
  -- income → income, expense → expense. A 'both' target (a revaluation leaf,
  -- an unparented "other" category) takes either, because it carries no
  -- direction of its own; a 'both' SOURCE cannot go to a directional target,
  -- since its rows may point both ways and half of them would land on the
  -- wrong side of every report.
  IF v_target.type <> 'both' AND v_target.type <> v_source.type THEN
    RAISE EXCEPTION 'merge_direction_mismatch: "%" is an % category and "%" is an % one — merging across the two would file money on the wrong side of every report',
      v_source.name, v_source.type, v_target.name, v_target.type
      USING ERRCODE = 'P0001';
  END IF;

  RETURN public.absorb_category(p_source_id, p_target_id, v_owner);
END;
$$;

COMMENT ON FUNCTION public.merge_categories(uuid, uuid, uuid) IS
  'Joins two categories in ONE transaction: every reference moves (transactions, split lines, budgets, recurring templates, expected items, the forecast figure), then the source is deleted. Balance-neutral. One financial_audit_log entry per ledger row moved, plus a category delete entry. Refuses groups (see merge_category_group), type roots, transfer/system/unassigned categories and cross-direction merges.';

-- ── merge_category_group ────────────────────────────────────────────────────
--
-- p_plan: {
--   "children": [{"id": uuid, "join_id": uuid | null}],   every category inside
--   "drop_budget_ids": [uuid]                             budgets not kept
-- }
CREATE OR REPLACE FUNCTION public.merge_category_group(
  p_source_id uuid,
  p_target_id uuid,
  p_plan jsonb,
  p_user_id uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_source public.categories;
  v_target public.categories;
  v_owner  uuid;
  v_children   jsonb := COALESCE(p_plan->'children', '[]'::jsonb);
  v_budgets    uuid[] := ARRAY(SELECT DISTINCT x::uuid FROM jsonb_array_elements_text(COALESCE(p_plan->'drop_budget_ids', '[]'::jsonb)) x ORDER BY 1);
  v_in_plan    uuid[];
  v_step       record;
  v_name       text;
  v_budget     public.budgets;
  v_before     public.categories;
  v_after      public.categories;
  v_one        jsonb;
  v_totals     jsonb := '{}'::jsonb;
  v_key        text;
  v_joined     integer := 0;
  v_moved      integer := 0;
  v_dropped    integer := 0;
BEGIN
  IF p_source_id IS NULL OR p_target_id IS NULL THEN
    RAISE EXCEPTION 'merge_needs_two_groups: a merge needs the group to merge away and the group to merge it into'
      USING ERRCODE = '22023';
  END IF;
  IF p_source_id = p_target_id THEN
    RAISE EXCEPTION 'merge_source_is_target: a group cannot be merged into itself'
      USING ERRCODE = '22023';
  END IF;

  -- Both groups and everything inside them, in id order, so two merges take
  -- their locks the same way round.
  PERFORM 1 FROM public.categories
   WHERE (id IN (p_source_id, p_target_id) OR parent_id IN (p_source_id, p_target_id))
     AND (p_user_id IS NULL OR user_id = p_user_id)
   ORDER BY id
   FOR UPDATE;

  SELECT * INTO v_source FROM public.categories
   WHERE id = p_source_id AND (p_user_id IS NULL OR user_id = p_user_id);
  IF NOT FOUND THEN
    RAISE EXCEPTION 'category_not_found' USING ERRCODE = 'P0002',
      HINT = 'The group being merged away no longer exists, or is not yours.';
  END IF;
  SELECT * INTO v_target FROM public.categories
   WHERE id = p_target_id AND (p_user_id IS NULL OR user_id = p_user_id);
  IF NOT FOUND THEN
    RAISE EXCEPTION 'category_not_found' USING ERRCODE = 'P0002',
      HINT = 'The group being merged into no longer exists, or is not yours.';
  END IF;
  v_owner := v_source.user_id;
  IF v_target.user_id <> v_owner THEN
    RAISE EXCEPTION 'categories belong to different users' USING ERRCODE = '28000';
  END IF;

  IF v_source.level <> 'sub' THEN
    RAISE EXCEPTION 'merge_source_is_not_group: "%" is not a group', v_source.name
      USING ERRCODE = 'P0001';
  END IF;
  IF v_target.level <> 'sub' THEN
    RAISE EXCEPTION 'merge_target_is_not_group: "%" is not a group', v_target.name
      USING ERRCODE = 'P0001';
  END IF;
  IF v_source.is_system IS TRUE OR v_source.is_transfer_category IS TRUE
     OR v_source.is_revaluation_category IS TRUE OR v_source.is_unassigned_bucket IS TRUE THEN
    RAISE EXCEPTION 'merge_source_is_system_category: "%" is a built-in group the app uses, so it cannot be merged away', v_source.name
      USING ERRCODE = 'P0001';
  END IF;
  IF v_target.is_system IS TRUE OR v_target.is_transfer_category IS TRUE
     OR v_target.is_revaluation_category IS TRUE OR v_target.is_unassigned_bucket IS TRUE THEN
    RAISE EXCEPTION 'merge_target_is_system_category: "%" is a built-in group the app uses, so nothing can be merged into it', v_target.name
      USING ERRCODE = 'P0001';
  END IF;
  IF v_target.is_active IS FALSE THEN
    RAISE EXCEPTION 'merge_target_inactive: "%" is hidden, so nothing can be filed under it. Pick a group that is in use', v_target.name
      USING ERRCODE = 'P0001';
  END IF;
  IF v_target.type <> 'both' AND v_target.type <> v_source.type THEN
    RAISE EXCEPTION 'merge_direction_mismatch: "%" is an % group and "%" is an % one. Merging across the two would file money on the wrong side of every report',
      v_source.name, v_source.type, v_target.name, v_target.type
      USING ERRCODE = 'P0001';
  END IF;
  -- A group cannot be emptied into something inside itself.
  IF EXISTS (
    WITH RECURSIVE up AS (
      SELECT v_target.parent_id AS id
      UNION
      SELECT c.parent_id FROM public.categories c JOIN up ON c.id = up.id
    )
    SELECT 1 FROM up WHERE id = p_source_id
  ) THEN
    RAISE EXCEPTION 'merge_target_is_inside_source: "%" is inside "%", so the one cannot be merged into the other', v_target.name, v_source.name
      USING ERRCODE = 'P0001';
  END IF;

  -- ── The plan still describes the ledger ──────────────────────────────────
  v_in_plan := ARRAY(SELECT (c->>'id')::uuid FROM jsonb_array_elements(v_children) c ORDER BY 1);
  IF v_in_plan IS DISTINCT FROM
     ARRAY(SELECT id FROM public.categories WHERE parent_id = p_source_id ORDER BY id)
  THEN
    RAISE EXCEPTION 'merge_plan_out_of_date: the categories in "%" have changed since this merge was laid out. Close it and look again', v_source.name
      USING ERRCODE = 'P0001';
  END IF;
  IF EXISTS (
    SELECT 1 FROM jsonb_array_elements(v_children) c
     WHERE c->>'join_id' IS NOT NULL
       AND NOT EXISTS (SELECT 1 FROM public.categories j
                        WHERE j.id = (c->>'join_id')::uuid AND j.parent_id = p_target_id)
  ) THEN
    RAISE EXCEPTION 'merge_plan_out_of_date: the categories in "%" have changed since this merge was laid out. Close it and look again', v_target.name
      USING ERRCODE = 'P0001';
  END IF;
  -- Only a budget on a category this merge is about may be dropped by it.
  IF EXISTS (
    SELECT 1 FROM unnest(v_budgets) d(id)
     WHERE NOT EXISTS (
       SELECT 1 FROM public.budgets b JOIN public.categories c
           ON c.id::text = b.category OR c.id = b.category_id
        WHERE b.id = d.id AND b.user_id = v_owner
          AND (c.id IN (p_source_id, p_target_id) OR c.parent_id IN (p_source_id, p_target_id)))
  ) THEN
    RAISE EXCEPTION 'merge_plan_out_of_date: a budget has changed since this merge was laid out. Close it and look again'
      USING ERRCODE = 'P0001';
  END IF;
  SELECT m.name INTO v_name
    FROM jsonb_array_elements(v_children) c
    JOIN public.categories m ON m.id = (c->>'id')::uuid
    JOIN public.categories t ON t.parent_id = p_target_id AND t.name = m.name
   WHERE c->>'join_id' IS NULL
   ORDER BY m.id
   LIMIT 1;
  IF FOUND THEN
    RAISE EXCEPTION 'merge_name_taken: "%" already has a category called "%". Join the two instead of moving it across', v_target.name, v_name
      USING ERRCODE = 'P0001';
  END IF;

  -- ── What the person chose not to keep ────────────────────────────────────
  FOR v_budget IN
    SELECT * FROM public.budgets
     WHERE user_id = v_owner AND id = ANY(v_budgets) ORDER BY id FOR UPDATE
  LOOP
    DELETE FROM public.budgets WHERE id = v_budget.id;
    PERFORM public.write_financial_audit(
      v_owner, 'budget', v_budget.id, 'delete', to_jsonb(v_budget), NULL);
    v_dropped := v_dropped + 1;
  END LOOP;

  -- ── What is inside, joined or moved ──────────────────────────────────────
  FOR v_step IN
    SELECT (c->>'id')::uuid AS id, (c->>'join_id')::uuid AS join_id
      FROM jsonb_array_elements(v_children) c ORDER BY 1
  LOOP
    IF v_step.join_id IS NOT NULL THEN
      v_one := public.merge_categories(v_step.id, v_step.join_id, v_owner);
      v_joined := v_joined + 1;
      FOR v_key IN SELECT unnest(ARRAY['transactions','split_lines','split_transactions','budgets','recurring','expected_items','forecast_adjustments']) LOOP
        v_totals := v_totals || jsonb_build_object(v_key,
          COALESCE((v_totals->>v_key)::integer, 0) + (v_one->>v_key)::integer);
      END LOOP;
    ELSE
      SELECT * INTO v_before FROM public.categories WHERE id = v_step.id;
      UPDATE public.categories SET parent_id = p_target_id, updated_at = now()
       WHERE id = v_step.id AND user_id = v_owner
      RETURNING * INTO v_after;
      PERFORM public.write_financial_audit(
        v_owner, 'category', v_step.id, 'update', to_jsonb(v_before), to_jsonb(v_after));
      v_moved := v_moved + 1;
    END IF;
  END LOOP;

  -- ── What was filed on the group itself, and then the group ───────────────
  v_one := public.absorb_category(p_source_id, p_target_id, v_owner);
  FOR v_key IN SELECT unnest(ARRAY['transactions','split_lines','split_transactions','budgets','recurring','expected_items','forecast_adjustments']) LOOP
    v_totals := v_totals || jsonb_build_object(v_key,
      COALESCE((v_totals->>v_key)::integer, 0) + (v_one->>v_key)::integer);
  END LOOP;

  RETURN v_totals || jsonb_build_object(
    'source_id',         p_source_id,
    'target_id',         p_target_id,
    'categories_joined', v_joined,
    'categories_moved',  v_moved,
    'budgets_dropped',   v_dropped
  );
END;
$$;

COMMENT ON FUNCTION public.merge_category_group(uuid, uuid, jsonb, uuid) IS
  'Joins one category group to another in ONE transaction, from a plan naming every category inside it: joined to one in the other group (an ordinary merge_categories) or moved across. Budgets the person chose not to keep are removed first. Refused whole when the plan no longer matches the ledger.';

-- FROM PUBLIC, anon by name: revoking PUBLIC alone leaves Supabase's own grant
-- to anon (20260725120000).
REVOKE ALL ON FUNCTION public.absorb_category(uuid, uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.absorb_category(uuid, uuid, uuid) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.merge_categories(uuid, uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.merge_categories(uuid, uuid, uuid) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.merge_category_group(uuid, uuid, jsonb, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.merge_category_group(uuid, uuid, jsonb, uuid) TO authenticated, service_role;

COMMIT;
