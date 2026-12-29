-- What is expected, as stored: items made by hand and the says about one
-- occurrence (20261202180000_expected_items.sql).
--
-- Proves, against the real schema and as the role a browser arrives as, that:
--
--   (a) the owner can write and read their own items and says, a say about a
--       pattern and a say about a hand-made item side by side, and a second
--       say about the same occurrence is refused by the unique pair the
--       app's upsert names;
--   (b) another login's rows are invisible, and cannot be updated or deleted
--       (row security filters them: nothing is touched);
--   (c) no row can name another login's account, as its own account, as the
--       other side of a transfer, or under a say: the composite keys refuse;
--   (d) an account with no plan reads its rows and is refused every write,
--       aloud (`plan_required`);
--   (e) the CHECKs hold: one subject per say, an amount only for an amount
--       say, two different accounts for a transfer, no end before the start;
--   (f) deleting an item takes its says; deleting an account takes its
--       items, the items naming it as the other side, and its says; a
--       deleted category leaves the item uncategorised;
--   (h) a transfer keeps the other account's figure and gives it back, refused
--       without another account or a positive figure; a say keeps one only when
--       it changes an amount on a hand-made item (20261229120000);
--   (g) the wipe clears both tables (by cascade), and a restore chunk for each
--       lands as the browser's role.
--
-- The checks run under `SET ROLE authenticated`. A superuser is exempt from row
-- security and from the plan guard, so a proof run as postgres would pass with
-- both deleted.
\set ON_ERROR_STOP on
\timing off

\set U_OWN   '''ee000000-0000-0000-0000-000000000001'''
\set U_OTHER '''ee000000-0000-0000-0000-000000000002'''
\set U_NONE  '''ee000000-0000-0000-0000-000000000003'''

-- ── Teardown ────────────────────────────────────────────────────────────────
RESET ROLE;
SELECT set_config('request.jwt.claims', '', false) IS NOT NULL AS claim_cleared;
DELETE FROM public.transactions        WHERE user_id IN (:U_OWN, :U_OTHER, :U_NONE);
DELETE FROM public.financial_audit_log WHERE user_id IN (:U_OWN, :U_OTHER, :U_NONE);
DELETE FROM public.users WHERE clerk_id LIKE 'clerk_expected_%';

-- ── Three logins: two on their sign-up trial, one with no plan ──────────────
INSERT INTO public.users (id, clerk_id, email) VALUES
  (:U_OWN,   'clerk_expected_own',   'expected-own@example.test'),
  (:U_OTHER, 'clerk_expected_other', 'expected-other@example.test'),
  (:U_NONE,  'clerk_expected_none',  'expected-none@example.test');
DELETE FROM public.subscriptions WHERE user_id = :U_NONE;

INSERT INTO public.categories (id, user_id, name, type, level) VALUES
  ('ee200000-0000-0000-0000-000000000001', :U_OWN,   'Bills', 'expense', 'type'),
  ('ee200000-0000-0000-0000-000000000002', :U_OTHER, 'Bills', 'expense', 'type');

INSERT INTO public.accounts (id, user_id, name, type, balance, initial_balance) VALUES
  ('ee100000-0000-0000-0000-000000000001', :U_OWN,   'Current', 'checking', 0, 0),
  ('ee100000-0000-0000-0000-000000000002', :U_OWN,   'Savings', 'savings',  0, 0),
  ('ee100000-0000-0000-0000-000000000021', :U_OWN,   'Pounds',  'checking', 0, 0),
  ('ee100000-0000-0000-0000-000000000022', :U_OWN,   'Dollars', 'savings',  0, 0),
  ('ee100000-0000-0000-0000-000000000003', :U_OTHER, 'Current', 'checking', 0, 0),
  ('ee100000-0000-0000-0000-000000000004', :U_NONE,  'Current', 'checking', 0, 0);

-- The other login's item and say, and the planless login's, written as the
-- server (this session is postgres: exempt).
INSERT INTO public.expected_items (id, user_id, account_id, description, amount_minor, direction, first_date, repeats) VALUES
  ('ee300000-0000-0000-0000-000000000003', :U_OTHER, 'ee100000-0000-0000-0000-000000000003', 'Their rent', 50000, 'out', DATE '2027-01-01', 'monthly'),
  ('ee300000-0000-0000-0000-000000000004', :U_NONE,  'ee100000-0000-0000-0000-000000000004', 'Already here', 1000, 'out', DATE '2027-01-01', 'none');
INSERT INTO public.expected_item_says (id, user_id, account_id, expected_item_id, occurrence_date, say) VALUES
  ('ee400000-0000-0000-0000-000000000003', :U_OTHER, 'ee100000-0000-0000-0000-000000000003', 'ee300000-0000-0000-0000-000000000003', DATE '2027-01-01', 'skip'),
  ('ee400000-0000-0000-0000-000000000004', :U_NONE,  'ee100000-0000-0000-0000-000000000004', 'ee300000-0000-0000-0000-000000000004', DATE '2027-01-01', 'skip');

SELECT
  (SELECT count(*) FROM public.subscriptions WHERE user_id = :U_OWN AND status = 'trialing') = 1 AS seed_present,
  (SELECT count(*) FROM public.subscriptions WHERE user_id = :U_NONE) = 0 AS seed_no_plan_has_no_row_correct;

-- Runs one statement as whoever calls it and says how it went: 'ok', or the
-- name in front of the error's first colon (or the constraint it named).
CREATE OR REPLACE FUNCTION public.zz_expected_spec_try(p_sql text) RETURNS text
LANGUAGE plpgsql AS $f$
DECLARE
  v_constraint text;
BEGIN
  EXECUTE p_sql;
  RETURN 'ok';
EXCEPTION WHEN OTHERS THEN
  GET STACKED DIAGNOSTICS v_constraint = CONSTRAINT_NAME;
  RETURN COALESCE(NULLIF(v_constraint, ''), split_part(SQLERRM, ':', 1));
END
$f$;
GRANT EXECUTE ON FUNCTION public.zz_expected_spec_try(text) TO authenticated, service_role;

-- How many rows a statement touched, run as whoever calls it.
CREATE OR REPLACE FUNCTION public.zz_expected_spec_count(p_sql text) RETURNS bigint
LANGUAGE plpgsql AS $f$
DECLARE
  v_n bigint;
BEGIN
  EXECUTE p_sql;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  RETURN v_n;
END
$f$;
GRANT EXECUTE ON FUNCTION public.zz_expected_spec_count(text) TO authenticated, service_role;

-- What Supabase grants and this harness does not: given for the tables this
-- file touches and taken back at the end, so no other file inherits them.
GRANT USAGE ON SCHEMA public TO authenticated, service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.accounts, public.transactions, public.categories,
  public.budgets, public.goals, public.investments, public.custom_reports, public.suggestion_dismissals,
  public.forecast_adjustments, public.dashboard_layouts, public.widget_preferences, public.notifications
  TO authenticated, service_role;

SET ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"sub":"clerk_expected_own","role":"authenticated"}', false) IS NOT NULL AS as_owner;

-- ── (a) The owner's own rows ────────────────────────────────────────────────
SELECT
  public.zz_expected_spec_try($q$INSERT INTO public.expected_items (id, user_id, account_id, counterpart_account_id, description, amount_minor, direction, category_id, first_date, repeats, ends_on)
    VALUES ('ee300000-0000-0000-0000-000000000001', 'ee000000-0000-0000-0000-000000000001', 'ee100000-0000-0000-0000-000000000001', NULL,
            'Window cleaner', 2000, 'out', 'ee200000-0000-0000-0000-000000000001', DATE '2027-01-10', 'monthly', DATE '2027-12-10')$q$) = 'ok'
    AS a_owner_inserts_an_item_correct,
  public.zz_expected_spec_try($q$INSERT INTO public.expected_items (id, user_id, account_id, counterpart_account_id, description, amount_minor, direction, first_date, repeats)
    VALUES ('ee300000-0000-0000-0000-000000000002', 'ee000000-0000-0000-0000-000000000001', 'ee100000-0000-0000-0000-000000000001', 'ee100000-0000-0000-0000-000000000002',
            'To savings', 10000, 'out', DATE '2027-01-01', 'monthly')$q$) = 'ok'
    AS a_owner_inserts_an_expected_transfer_correct,
  public.zz_expected_spec_try($q$INSERT INTO public.expected_item_says (id, user_id, account_id, expected_item_id, occurrence_date, say, amount_minor)
    VALUES ('ee400000-0000-0000-0000-000000000001', 'ee000000-0000-0000-0000-000000000001', 'ee100000-0000-0000-0000-000000000001',
            'ee300000-0000-0000-0000-000000000001', DATE '2027-02-10', 'amount', 2500)$q$) = 'ok'
    AS a_owner_says_about_an_item_correct,
  public.zz_expected_spec_try($q$INSERT INTO public.expected_item_says (id, user_id, account_id, pattern_subject, occurrence_date, say)
    VALUES ('ee400000-0000-0000-0000-000000000002', 'ee000000-0000-0000-0000-000000000001', 'ee100000-0000-0000-0000-000000000001',
            'out::energy co', DATE '2027-01-05', 'skip')$q$) = 'ok'
    AS a_owner_says_about_a_pattern_correct;

SELECT
  public.zz_expected_spec_try($q$INSERT INTO public.expected_item_says (user_id, account_id, pattern_subject, occurrence_date, say)
    VALUES ('ee000000-0000-0000-0000-000000000001', 'ee100000-0000-0000-0000-000000000001', 'out::energy co', DATE '2027-01-05', 'keep')$q$)
    = 'expected_item_says_one_per_pattern_occurrence'
    AS a_a_second_pattern_say_is_refused_by_its_pair_correct,
  public.zz_expected_spec_try($q$INSERT INTO public.expected_item_says (user_id, account_id, expected_item_id, occurrence_date, say)
    VALUES ('ee000000-0000-0000-0000-000000000001', 'ee100000-0000-0000-0000-000000000001', 'ee300000-0000-0000-0000-000000000001', DATE '2027-02-10', 'skip')$q$)
    = 'expected_item_says_one_per_item_occurrence'
    AS a_a_second_item_say_is_refused_by_its_pair_correct,
  public.zz_expected_spec_try($q$INSERT INTO public.expected_item_says (user_id, account_id, pattern_subject, occurrence_date, say)
    VALUES ('ee000000-0000-0000-0000-000000000001', 'ee100000-0000-0000-0000-000000000001', 'out::energy co', DATE '2027-01-05', 'keep')
    ON CONFLICT (user_id, account_id, pattern_subject, occurrence_date) DO UPDATE SET say = excluded.say$q$) = 'ok'
    AS a_the_upsert_replaces_a_pattern_say_correct;

SELECT
  (SELECT count(*) FROM public.expected_items) = 2 AS a_owner_sees_its_two_items_only_correct,
  (SELECT count(*) FROM public.expected_item_says) = 2 AS a_owner_sees_its_two_says_only_correct,
  (SELECT say FROM public.expected_item_says WHERE id = 'ee400000-0000-0000-0000-000000000002') = 'keep'
    AS a_the_replaced_say_kept_its_id_correct;

-- ── (b) Another login's rows ────────────────────────────────────────────────
SELECT
  (SELECT count(*) FROM public.expected_items WHERE id = 'ee300000-0000-0000-0000-000000000003') = 0
    AS b_their_item_is_invisible_correct,
  (SELECT count(*) FROM public.expected_item_says WHERE id = 'ee400000-0000-0000-0000-000000000003') = 0
    AS b_their_say_is_invisible_correct,
  public.zz_expected_spec_count($q$UPDATE public.expected_items SET description = 'Mine now' WHERE id = 'ee300000-0000-0000-0000-000000000003'$q$) = 0
    AS b_their_item_cannot_be_updated_correct,
  public.zz_expected_spec_count($q$DELETE FROM public.expected_item_says WHERE id = 'ee400000-0000-0000-0000-000000000003'$q$) = 0
    AS b_their_say_cannot_be_deleted_correct,
  public.zz_expected_spec_try($q$INSERT INTO public.expected_items (user_id, account_id, description, amount_minor, direction, first_date)
    VALUES ('ee000000-0000-0000-0000-000000000002', 'ee100000-0000-0000-0000-000000000003', 'Planted', 100, 'out', DATE '2027-01-01')$q$) <> 'ok'
    AS b_an_item_cannot_be_written_as_them_correct;

-- ── (c) No row names another login's account or item ────────────────────────
SELECT
  public.zz_expected_spec_try($q$INSERT INTO public.expected_items (user_id, account_id, description, amount_minor, direction, first_date)
    VALUES ('ee000000-0000-0000-0000-000000000001', 'ee100000-0000-0000-0000-000000000003', 'Their account', 100, 'out', DATE '2027-01-01')$q$)
    = 'expected_items_account_id_user_fkey'
    AS c_an_item_cannot_sit_in_their_account_correct,
  public.zz_expected_spec_try($q$INSERT INTO public.expected_items (user_id, account_id, counterpart_account_id, description, amount_minor, direction, first_date)
    VALUES ('ee000000-0000-0000-0000-000000000001', 'ee100000-0000-0000-0000-000000000001', 'ee100000-0000-0000-0000-000000000003', 'To them', 100, 'out', DATE '2027-01-01')$q$)
    = 'expected_items_counterpart_account_id_user_fkey'
    AS c_a_transfer_cannot_name_their_account_correct,
  public.zz_expected_spec_try($q$INSERT INTO public.expected_item_says (user_id, account_id, expected_item_id, occurrence_date, say)
    VALUES ('ee000000-0000-0000-0000-000000000001', 'ee100000-0000-0000-0000-000000000001', 'ee300000-0000-0000-0000-000000000003', DATE '2027-01-02', 'skip')$q$)
    = 'expected_item_says_item_user_fkey'
    AS c_a_say_cannot_name_their_item_correct,
  public.zz_expected_spec_try($q$INSERT INTO public.expected_item_says (user_id, account_id, pattern_subject, occurrence_date, say)
    VALUES ('ee000000-0000-0000-0000-000000000001', 'ee100000-0000-0000-0000-000000000003', 'out::rent', DATE '2027-01-01', 'skip')$q$)
    = 'expected_item_says_account_id_user_fkey'
    AS c_a_say_cannot_name_their_account_correct;

-- ── (e) The CHECKs ──────────────────────────────────────────────────────────
SELECT
  public.zz_expected_spec_try($q$INSERT INTO public.expected_item_says (user_id, account_id, pattern_subject, expected_item_id, occurrence_date, say)
    VALUES ('ee000000-0000-0000-0000-000000000001', 'ee100000-0000-0000-0000-000000000001', 'out::x', 'ee300000-0000-0000-0000-000000000001', DATE '2027-03-10', 'skip')$q$)
    = 'expected_item_says_one_subject'
    AS e_a_say_has_one_subject_correct,
  public.zz_expected_spec_try($q$INSERT INTO public.expected_item_says (user_id, account_id, pattern_subject, occurrence_date, say)
    VALUES ('ee000000-0000-0000-0000-000000000001', 'ee100000-0000-0000-0000-000000000001', 'out::x', DATE '2027-03-10', 'amount')$q$)
    = 'expected_item_says_amount_for_amount'
    AS e_an_amount_say_needs_an_amount_correct,
  public.zz_expected_spec_try($q$INSERT INTO public.expected_item_says (user_id, account_id, pattern_subject, occurrence_date, say, amount_minor)
    VALUES ('ee000000-0000-0000-0000-000000000001', 'ee100000-0000-0000-0000-000000000001', 'out::x', DATE '2027-03-10', 'skip', 500)$q$)
    = 'expected_item_says_amount_for_amount'
    AS e_a_skip_carries_no_amount_correct,
  public.zz_expected_spec_try($q$INSERT INTO public.expected_items (user_id, account_id, counterpart_account_id, description, amount_minor, direction, first_date)
    VALUES ('ee000000-0000-0000-0000-000000000001', 'ee100000-0000-0000-0000-000000000001', 'ee100000-0000-0000-0000-000000000001', 'To itself', 100, 'out', DATE '2027-01-01')$q$)
    = 'expected_items_two_accounts'
    AS e_a_transfer_needs_two_accounts_correct,
  public.zz_expected_spec_try($q$INSERT INTO public.expected_items (user_id, account_id, description, amount_minor, direction, first_date, repeats, ends_on)
    VALUES ('ee000000-0000-0000-0000-000000000001', 'ee100000-0000-0000-0000-000000000001', 'Backwards', 100, 'out', DATE '2027-01-01', 'monthly', DATE '2026-12-01')$q$)
    = 'expected_items_end_follows_start'
    AS e_no_end_before_the_start_correct,
  public.zz_expected_spec_try($q$INSERT INTO public.expected_items (user_id, account_id, description, amount_minor, direction, first_date)
    VALUES ('ee000000-0000-0000-0000-000000000001', 'ee100000-0000-0000-0000-000000000001', 'Nothing', 0, 'out', DATE '2027-01-01')$q$)
    = 'expected_items_amount_minor_check'
    AS e_an_amount_is_above_zero_correct;

-- ── (f) What goes with what ─────────────────────────────────────────────────
SELECT
  public.zz_expected_spec_try($q$DELETE FROM public.categories WHERE id = 'ee200000-0000-0000-0000-000000000001'$q$) = 'ok'
    AS f_deleting_the_category_is_allowed_correct;
SELECT
  (SELECT category_id IS NULL FROM public.expected_items WHERE id = 'ee300000-0000-0000-0000-000000000001')
    AS f_a_deleted_category_leaves_the_item_uncategorised_correct;
SELECT
  public.zz_expected_spec_try($q$DELETE FROM public.expected_items WHERE id = 'ee300000-0000-0000-0000-000000000001'$q$) = 'ok'
    AS f_deleting_an_item_is_allowed_correct;
SELECT
  (SELECT count(*) FROM public.expected_item_says WHERE expected_item_id = 'ee300000-0000-0000-0000-000000000001') = 0
    AS f_deleting_an_item_takes_its_says_correct;
SELECT
  public.zz_expected_spec_try($q$DELETE FROM public.accounts WHERE id = 'ee100000-0000-0000-0000-000000000002'$q$) = 'ok'
    AS f_deleting_the_savings_account_is_allowed_correct;
SELECT
  (SELECT count(*) FROM public.expected_items WHERE id = 'ee300000-0000-0000-0000-000000000002') = 0
    AS f_a_transfer_goes_with_its_other_account_correct;

-- ── (d) No plan: read-only, aloud ───────────────────────────────────────────
SELECT set_config('request.jwt.claims', '{"sub":"clerk_expected_none","role":"authenticated"}', false) IS NOT NULL AS as_no_plan;
SELECT
  NOT public.requesting_user_holds_plan() AS d_no_plan_holds_none_correct,
  (SELECT count(*) FROM public.expected_items) = 1 AS d_no_plan_still_reads_its_items_correct,
  (SELECT count(*) FROM public.expected_item_says) = 1 AS d_no_plan_still_reads_its_says_correct,
  public.zz_expected_spec_try($q$INSERT INTO public.expected_items (user_id, account_id, description, amount_minor, direction, first_date)
    VALUES ('ee000000-0000-0000-0000-000000000003', 'ee100000-0000-0000-0000-000000000004', 'Should not land', 100, 'out', DATE '2027-01-01')$q$) = 'plan_required'
    AS d_item_insert_refused_by_name_correct,
  public.zz_expected_spec_try($q$UPDATE public.expected_items SET description = 'Edited' WHERE id = 'ee300000-0000-0000-0000-000000000004'$q$) = 'plan_required'
    AS d_item_update_refused_by_name_correct,
  public.zz_expected_spec_try($q$DELETE FROM public.expected_items WHERE id = 'ee300000-0000-0000-0000-000000000004'$q$) = 'plan_required'
    AS d_item_delete_refused_by_name_correct,
  public.zz_expected_spec_try($q$INSERT INTO public.expected_item_says (user_id, account_id, pattern_subject, occurrence_date, say)
    VALUES ('ee000000-0000-0000-0000-000000000003', 'ee100000-0000-0000-0000-000000000004', 'out::x', DATE '2027-01-01', 'skip')$q$) = 'plan_required'
    AS d_say_insert_refused_by_name_correct,
  public.zz_expected_spec_try($q$DELETE FROM public.expected_item_says WHERE id = 'ee400000-0000-0000-0000-000000000004'$q$) = 'plan_required'
    AS d_say_delete_refused_by_name_correct;

-- ── (h) The other account's figure ──────────────────────────────────────────
SELECT set_config('request.jwt.claims', '{"sub":"clerk_expected_own","role":"authenticated"}', false) IS NOT NULL AS as_owner_for_h;
SELECT
  public.zz_expected_spec_try($q$INSERT INTO public.expected_items (id, user_id, account_id, counterpart_account_id, description, amount_minor, counterpart_amount_minor, direction, first_date)
    VALUES ('ee300000-0000-0000-0000-000000000021', 'ee000000-0000-0000-0000-000000000001', 'ee100000-0000-0000-0000-000000000021', 'ee100000-0000-0000-0000-000000000022', 'Holiday money', 10000, 12500, 'out', DATE '2027-01-01')$q$) = 'ok'
    AS h_both_figures_are_kept_correct,
  public.zz_expected_spec_try($q$INSERT INTO public.expected_items (user_id, account_id, description, amount_minor, counterpart_amount_minor, direction, first_date)
    VALUES ('ee000000-0000-0000-0000-000000000001', 'ee100000-0000-0000-0000-000000000021', 'No other side', 10000, 12500, 'out', DATE '2027-01-01')$q$) IS DISTINCT FROM 'ok'
    AS h_a_figure_needs_another_account_correct,
  public.zz_expected_spec_try($q$UPDATE public.expected_items SET counterpart_amount_minor = 0 WHERE id = 'ee300000-0000-0000-0000-000000000021'$q$) IS DISTINCT FROM 'ok'
    AS h_a_figure_is_above_zero_correct,
  public.zz_expected_spec_try($q$INSERT INTO public.expected_item_says (user_id, account_id, expected_item_id, occurrence_date, say, amount_minor, counterpart_amount_minor)
    VALUES ('ee000000-0000-0000-0000-000000000001', 'ee100000-0000-0000-0000-000000000021', 'ee300000-0000-0000-0000-000000000021', DATE '2027-01-01', 'amount', 20000, 25500)$q$) = 'ok'
    AS h_a_say_changes_both_sides_correct,
  public.zz_expected_spec_try($q$UPDATE public.expected_item_says SET say = 'skip', amount_minor = NULL WHERE expected_item_id = 'ee300000-0000-0000-0000-000000000021'$q$) IS DISTINCT FROM 'ok'
    AS h_a_skip_carries_no_figure_correct,
  public.zz_expected_spec_try($q$INSERT INTO public.expected_item_says (user_id, account_id, pattern_subject, occurrence_date, say, amount_minor, counterpart_amount_minor)
    VALUES ('ee000000-0000-0000-0000-000000000001', 'ee100000-0000-0000-0000-000000000021', 'out::y', DATE '2027-01-01', 'amount', 20000, 25500)$q$) IS DISTINCT FROM 'ok'
    AS h_a_pattern_say_has_one_side_correct;
SELECT
  (SELECT counterpart_amount_minor FROM public.expected_items WHERE id = 'ee300000-0000-0000-0000-000000000021') IS NOT DISTINCT FROM 12500
    AS h_the_figure_reads_back_correct,
  (SELECT counterpart_amount_minor FROM public.expected_item_says WHERE expected_item_id = 'ee300000-0000-0000-0000-000000000021') IS NOT DISTINCT FROM 25500
    AS h_the_said_figure_reads_back_correct;

-- ── (g) The wipe clears both; a restore puts both back ──────────────────────
SELECT set_config('request.jwt.claims', '{"sub":"clerk_expected_own","role":"authenticated"}', false) IS NOT NULL AS as_owner_again;
SELECT
  public.zz_expected_spec_try($q$SELECT public.wipe_user_financial_data('DELETE EVERYTHING')$q$) = 'ok'
    AS g_the_wipe_runs_correct;
SELECT
  (SELECT count(*) FROM public.expected_items) = 0 AS g_the_wipe_cleared_the_items_correct,
  (SELECT count(*) FROM public.expected_item_says) = 0 AS g_the_wipe_cleared_the_says_correct;
SELECT
  public.zz_expected_spec_try($q$SELECT public.restore_user_chunk('accounts', jsonb_build_array(jsonb_build_object(
      'id', 'ee100000-0000-0000-0000-000000000011', 'name', 'Restored', 'type', 'checking', 'balance', 0, 'initial_balance', 0), jsonb_build_object(
      'id', 'ee100000-0000-0000-0000-000000000012', 'name', 'Restored too', 'type', 'savings', 'balance', 0, 'initial_balance', 0)))$q$) = 'ok'
    AS g_an_account_restores_correct,
  public.zz_expected_spec_try($q$SELECT public.restore_user_chunk('expected_items', jsonb_build_array(jsonb_build_object(
      'id', 'ee300000-0000-0000-0000-000000000011', 'account_id', 'ee100000-0000-0000-0000-000000000011',
      'counterpart_account_id', 'ee100000-0000-0000-0000-000000000012', 'counterpart_amount_minor', 1900,
      'description', 'Restored item', 'amount_minor', 1500, 'direction', 'out', 'first_date', '2027-02-01', 'repeats', 'weekly')))$q$) = 'ok'
    AS g_an_item_restores_correct,
  public.zz_expected_spec_try($q$SELECT public.restore_user_chunk('expected_item_says', jsonb_build_array(jsonb_build_object(
      'id', 'ee400000-0000-0000-0000-000000000011', 'account_id', 'ee100000-0000-0000-0000-000000000011',
      'expected_item_id', 'ee300000-0000-0000-0000-000000000011', 'occurrence_date', '2027-02-08', 'say', 'skip')))$q$) = 'ok'
    AS g_a_say_restores_correct;
SELECT
  (SELECT user_id FROM public.expected_items WHERE id = 'ee300000-0000-0000-0000-000000000011') = 'ee000000-0000-0000-0000-000000000001'
    AS g_the_restored_item_is_owned_by_the_caller_correct,
  (SELECT counterpart_amount_minor FROM public.expected_items WHERE id = 'ee300000-0000-0000-0000-000000000011') IS NOT DISTINCT FROM 1900
    AS g_the_other_sides_figure_restores_correct,
  (SELECT count(*) FROM public.expected_item_says) = 1 AS g_the_restored_say_is_present;

-- ── Teardown ────────────────────────────────────────────────────────────────
RESET ROLE;
SELECT set_config('request.jwt.claims', '', false) IS NOT NULL AS claim_cleared;
REVOKE SELECT, INSERT, UPDATE, DELETE ON public.accounts, public.transactions, public.categories,
  public.budgets, public.goals, public.investments, public.custom_reports, public.suggestion_dismissals,
  public.forecast_adjustments, public.dashboard_layouts, public.widget_preferences, public.notifications
  FROM authenticated, service_role;
DROP FUNCTION public.zz_expected_spec_try(text);
DROP FUNCTION public.zz_expected_spec_count(text);
DELETE FROM public.transactions        WHERE user_id IN (:U_OWN, :U_OTHER, :U_NONE);
DELETE FROM public.financial_audit_log WHERE user_id IN (:U_OWN, :U_OTHER, :U_NONE);
DELETE FROM public.users WHERE clerk_id LIKE 'clerk_expected_%';
