-- Merging a category group (20261229180000_merge_category_group.sql), as the
-- role a browser arrives as. The two-engine specs run as postgres, which is
-- exempt from row security and the plan guard; this file is about those:
--
--   (a) the owner joins one group to another: the join, the move, what was
--       filed on the group itself, the budget not kept, the expected item;
--   (b) another login's group is not found, on either side, and is untouched;
--   (c) an account with no plan is refused aloud and nothing moves;
--   (d) a refusal part way (a stale budget) leaves everything as it was;
--   (e) a visitor who is not signed in cannot call any of the three functions.
\set ON_ERROR_STOP on
\timing off

\set U_OWN   '''ec000000-0000-0000-0000-000000000001'''
\set U_OTHER '''ec000000-0000-0000-0000-000000000002'''
\set U_NONE  '''ec000000-0000-0000-0000-000000000003'''

RESET ROLE;
SELECT set_config('request.jwt.claims', '', false) IS NOT NULL AS claim_cleared;
DELETE FROM public.transactions        WHERE user_id IN (:U_OWN, :U_OTHER, :U_NONE);
DELETE FROM public.financial_audit_log WHERE user_id IN (:U_OWN, :U_OTHER, :U_NONE);
DELETE FROM public.users WHERE clerk_id LIKE 'clerk_group_%';

INSERT INTO public.users (id, clerk_id, email) VALUES
  (:U_OWN,   'clerk_group_own',   'group-own@example.test'),
  (:U_OTHER, 'clerk_group_other', 'group-other@example.test'),
  (:U_NONE,  'clerk_group_none',  'group-none@example.test');
DELETE FROM public.subscriptions WHERE user_id = :U_NONE;

INSERT INTO public.categories (id, user_id, name, type, level, parent_id) VALUES
  ('ec200000-0000-0000-0000-000000000001', :U_OWN,   'Food',      'expense', 'sub', NULL),
  ('ec200000-0000-0000-0000-000000000002', :U_OWN,   'Household', 'expense', 'sub', NULL),
  ('ec200000-0000-0000-0000-000000000006', :U_OTHER, 'Theirs',    'expense', 'sub', NULL),
  ('ec200000-0000-0000-0000-000000000007', :U_NONE,  'Food',      'expense', 'sub', NULL),
  ('ec200000-0000-0000-0000-000000000008', :U_NONE,  'Household', 'expense', 'sub', NULL);
INSERT INTO public.categories (id, user_id, name, type, level, parent_id) VALUES
  ('ec200000-0000-0000-0000-000000000003', :U_OWN, 'Fruit',  'expense', 'detail', 'ec200000-0000-0000-0000-000000000001'),
  ('ec200000-0000-0000-0000-000000000004', :U_OWN, 'Snacks', 'expense', 'detail', 'ec200000-0000-0000-0000-000000000001'),
  ('ec200000-0000-0000-0000-000000000005', :U_OWN, 'Fruit',  'expense', 'detail', 'ec200000-0000-0000-0000-000000000002');
INSERT INTO public.accounts (id, user_id, name, type, balance, initial_balance) VALUES
  ('ec100000-0000-0000-0000-000000000001', :U_OWN, 'Current', 'checking', -12, 0);
INSERT INTO public.transactions (id, user_id, account_id, description, amount, type, date, category) VALUES
  ('ec300000-0000-0000-0000-000000000001', :U_OWN, 'ec100000-0000-0000-0000-000000000001', 'On the group', -5, 'expense', DATE '2026-01-01', 'ec200000-0000-0000-0000-000000000001'),
  ('ec300000-0000-0000-0000-000000000002', :U_OWN, 'ec100000-0000-0000-0000-000000000001', 'Apples',       -7, 'expense', DATE '2026-01-02', 'ec200000-0000-0000-0000-000000000003');
INSERT INTO public.budgets (id, user_id, name, amount, period, category, category_id, start_date) VALUES
  ('ec400000-0000-0000-0000-000000000001', :U_OWN, 'Fruit', 30, 'monthly', 'ec200000-0000-0000-0000-000000000003', 'ec200000-0000-0000-0000-000000000003', DATE '2026-01-01'),
  ('ec400000-0000-0000-0000-000000000002', :U_OWN, 'Fruit', 40, 'monthly', 'ec200000-0000-0000-0000-000000000005', 'ec200000-0000-0000-0000-000000000005', DATE '2026-01-01');
INSERT INTO public.expected_items (id, user_id, account_id, description, amount_minor, direction, category_id, first_date, repeats) VALUES
  ('ec500000-0000-0000-0000-000000000001', :U_OWN, 'ec100000-0000-0000-0000-000000000001', 'Fruit box', 900, 'out', 'ec200000-0000-0000-0000-000000000003', DATE '2030-01-01', 'none');

CREATE OR REPLACE FUNCTION public.zz_group_spec_try(p_sql text) RETURNS text
LANGUAGE plpgsql AS $f$
BEGIN
  EXECUTE p_sql;
  RETURN 'ok';
EXCEPTION WHEN OTHERS THEN
  RETURN split_part(SQLERRM, ':', 1);
END
$f$;
GRANT EXECUTE ON FUNCTION public.zz_group_spec_try(text) TO authenticated;
GRANT USAGE ON SCHEMA public TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.accounts, public.transactions, public.categories,
  public.budgets, public.forecast_adjustments, public.transaction_splits, public.recurring_transactions,
  public.expected_items TO authenticated;

SET ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"sub":"clerk_group_own","role":"authenticated"}', false) IS NOT NULL AS as_owner;

-- ── (d) then (b): refusals change nothing ───────────────────────────────────
SELECT
  public.zz_group_spec_try($q$SELECT public.merge_category_group('ec200000-0000-0000-0000-000000000001', 'ec200000-0000-0000-0000-000000000002',
    '{"children":[{"id":"ec200000-0000-0000-0000-000000000003","join_id":"ec200000-0000-0000-0000-000000000005"},{"id":"ec200000-0000-0000-0000-000000000004","join_id":null}],
      "drop_budget_ids":["ec400000-0000-0000-0000-000000000002","ec400000-0000-0000-0000-0000000000ff"]}')$q$) = 'merge_plan_out_of_date'
    AS d_a_budget_that_is_not_there_refuses_correct,
  public.zz_group_spec_try($q$SELECT public.merge_category_group('ec200000-0000-0000-0000-000000000001', 'ec200000-0000-0000-0000-000000000006', '{"children":[]}')$q$) = 'category_not_found'
    AS b_another_logins_group_is_not_a_target_correct,
  public.zz_group_spec_try($q$SELECT public.merge_category_group('ec200000-0000-0000-0000-000000000006', 'ec200000-0000-0000-0000-000000000001', '{"children":[]}')$q$) = 'category_not_found'
    AS b_another_logins_group_is_not_a_source_correct,
  public.zz_group_spec_try($q$SELECT public.absorb_category('ec200000-0000-0000-0000-000000000006', 'ec200000-0000-0000-0000-000000000001', 'ec000000-0000-0000-0000-000000000002')$q$) = 'category_not_found'
    AS b_naming_the_other_owner_finds_nothing_correct;
SELECT
  (SELECT count(*) FROM public.budgets) = 2 AS d_both_budgets_untouched,
  (SELECT count(*) FROM public.categories) = 5 AS d_every_category_untouched;

-- ── (a) The owner's own merge ───────────────────────────────────────────────
SELECT public.merge_category_group('ec200000-0000-0000-0000-000000000001', 'ec200000-0000-0000-0000-000000000002',
  '{"children":[{"id":"ec200000-0000-0000-0000-000000000003","join_id":"ec200000-0000-0000-0000-000000000005"},{"id":"ec200000-0000-0000-0000-000000000004","join_id":null}],
    "drop_budget_ids":["ec400000-0000-0000-0000-000000000002"]}', :U_OWN)
  @> '{"categories_joined":1,"categories_moved":1,"budgets_dropped":1,"budgets":1,"transactions":2,"expected_items":1}'::jsonb AS a_the_counts_correct;
SELECT
  (SELECT count(*) FROM public.categories) = 3 AS a_the_group_and_the_joined_one_are_gone_correct,
  (SELECT parent_id FROM public.categories WHERE id = 'ec200000-0000-0000-0000-000000000004') IS NOT DISTINCT FROM 'ec200000-0000-0000-0000-000000000002' AS a_snacks_moved_across_correct,
  (SELECT category FROM public.transactions WHERE id = 'ec300000-0000-0000-0000-000000000001') IS NOT DISTINCT FROM 'ec200000-0000-0000-0000-000000000002' AS a_the_groups_own_row_follows_correct,
  (SELECT category FROM public.transactions WHERE id = 'ec300000-0000-0000-0000-000000000002') IS NOT DISTINCT FROM 'ec200000-0000-0000-0000-000000000005' AS a_the_joined_row_follows_correct,
  (SELECT category_id FROM public.expected_items) IS NOT DISTINCT FROM 'ec200000-0000-0000-0000-000000000005' AS a_the_expected_item_follows_correct,
  (SELECT string_agg(amount::int::text || category, ',') FROM public.budgets) IS NOT DISTINCT FROM '30ec200000-0000-0000-0000-000000000005' AS a_the_chosen_budget_stays_correct,
  (SELECT balance FROM public.accounts) = -12 AS a_the_balance_untouched;

-- ── (c) No plan, no merge ───────────────────────────────────────────────────
SELECT set_config('request.jwt.claims', '{"sub":"clerk_group_none","role":"authenticated"}', false) IS NOT NULL AS as_no_plan;
SELECT
  public.zz_group_spec_try($q$SELECT public.merge_category_group('ec200000-0000-0000-0000-000000000007', 'ec200000-0000-0000-0000-000000000008', '{"children":[]}')$q$) = 'plan_required' AS c_refused_aloud_correct,
  (SELECT count(*) FROM public.categories) = 2 AS c_both_groups_untouched;

-- ── (e) Not signed in ───────────────────────────────────────────────────────
RESET ROLE;
SELECT
  NOT has_function_privilege('anon', 'public.merge_category_group(uuid,uuid,jsonb,uuid)', 'EXECUTE') AS e_group_closed_to_visitors_correct,
  NOT has_function_privilege('anon', 'public.absorb_category(uuid,uuid,uuid)', 'EXECUTE') AS e_absorb_closed_to_visitors_correct,
  NOT has_function_privilege('anon', 'public.merge_categories(uuid,uuid,uuid)', 'EXECUTE') AS e_leaf_closed_to_visitors_correct,
  (SELECT count(*) FROM public.categories WHERE user_id = :U_OTHER) = 1 AS b_the_other_logins_group_untouched;

SELECT set_config('request.jwt.claims', '', false) IS NOT NULL AS claim_cleared;
REVOKE SELECT, INSERT, UPDATE, DELETE ON public.accounts, public.transactions, public.categories,
  public.budgets, public.forecast_adjustments, public.transaction_splits, public.recurring_transactions FROM authenticated;
DROP FUNCTION public.zz_group_spec_try(text);
DELETE FROM public.transactions        WHERE user_id IN (:U_OWN, :U_OTHER, :U_NONE);
DELETE FROM public.financial_audit_log WHERE user_id IN (:U_OWN, :U_OTHER, :U_NONE);
DELETE FROM public.users WHERE clerk_id LIKE 'clerk_group_%';
