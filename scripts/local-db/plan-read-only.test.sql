-- An account with no plan is read-only: it reads everything and changes nothing.
--
-- 20261130120000_read_only_without_a_plan.sql puts one statement trigger on
-- every ledger table. This file proves, against the real schema and as the
-- role a browser arrives as, that:
--
--   (a) every way of holding a plan still writes: the sign-up trial, a
--       complimentary plan, and a bought Premium;
--   (b) an account with no plan reads its ledger and is refused INSERT, UPDATE
--       and DELETE aloud, by name (`plan_required`), directly and through the
--       write RPC the app uses;
--   (c) a trial past its end date is refused the same way;
--   (d) what is not ledger stays writable (preferences);
--   (e) the server (service role) is not held to it;
--   (f) erasing is not editing: the wipe still clears a lapsed account;
--   (g) the refusal is the plan and nothing else: give the same account a
--       plan and the same statement succeeds.
--
-- Unlike the other files here, the checks run under `SET ROLE authenticated`.
-- A superuser is exempt from the trigger and from row security alike, so
-- proofs run as postgres would pass with the trigger deleted.
\set ON_ERROR_STOP on
\timing off

\set U_TRIAL '''fa000000-0000-0000-0000-000000000001'''
\set U_COMP  '''fa000000-0000-0000-0000-000000000002'''
\set U_PREM  '''fa000000-0000-0000-0000-000000000003'''
\set U_NONE  '''fa000000-0000-0000-0000-000000000004'''
\set U_ENDED '''fa000000-0000-0000-0000-000000000005'''

-- ── Teardown ────────────────────────────────────────────────────────────────
RESET ROLE;
SELECT set_config('request.jwt.claims', '', false) IS NOT NULL AS claim_cleared;
DELETE FROM public.transactions       WHERE user_id IN (:U_TRIAL, :U_COMP, :U_PREM, :U_NONE, :U_ENDED);
DELETE FROM public.financial_audit_log WHERE user_id IN (:U_TRIAL, :U_COMP, :U_PREM, :U_NONE, :U_ENDED);
DELETE FROM public.users WHERE clerk_id LIKE 'clerk_plan_%';

-- ── Five logins ─────────────────────────────────────────────────────────────
-- Creating a user starts its thirty-day trial (20261129160000), so the trial
-- account needs nothing more and the others are edited into their state.
INSERT INTO public.users (id, clerk_id, email) VALUES
  (:U_TRIAL, 'clerk_plan_trial', 'plan-trial@example.test'),
  (:U_COMP,  'clerk_plan_comp',  'plan-comp@example.test'),
  (:U_PREM,  'clerk_plan_prem',  'plan-prem@example.test'),
  (:U_NONE,  'clerk_plan_none',  'plan-none@example.test'),
  (:U_ENDED, 'clerk_plan_ended', 'plan-ended@example.test');

UPDATE public.subscriptions SET status = 'active', trial_start = NULL, trial_end = NULL
 WHERE user_id = :U_COMP;
UPDATE public.subscriptions SET tier = 'premium', status = 'active', stripe_subscription_id = 'sub_plan_spec',
       trial_start = NULL, trial_end = NULL
 WHERE user_id = :U_PREM;
DELETE FROM public.subscriptions WHERE user_id = :U_NONE;
UPDATE public.subscriptions SET trial_end = now() - interval '1 day' WHERE user_id = :U_ENDED;

SELECT
  (SELECT count(*) FROM public.subscriptions WHERE user_id = :U_TRIAL AND status = 'trialing' AND trial_end > now()) = 1
    AS seed_trial_is_running_correct,
  (SELECT count(*) FROM public.subscriptions WHERE user_id = :U_NONE) = 0
    AS seed_no_plan_has_no_row_correct;

-- A ledger each, written by the server (this session is postgres: exempt).
INSERT INTO public.categories (id, user_id, name, type, level) VALUES
  ('fa200000-0000-0000-0000-000000000001', :U_TRIAL, 'Transfer', 'both', 'type'),
  ('fa200000-0000-0000-0000-000000000002', :U_COMP,  'Transfer', 'both', 'type'),
  ('fa200000-0000-0000-0000-000000000003', :U_PREM,  'Transfer', 'both', 'type'),
  ('fa200000-0000-0000-0000-000000000004', :U_NONE,  'Transfer', 'both', 'type'),
  ('fa200000-0000-0000-0000-000000000005', :U_ENDED, 'Transfer', 'both', 'type');

INSERT INTO public.accounts (id, user_id, name, type, balance, initial_balance) VALUES
  ('fa100000-0000-0000-0000-000000000001', :U_TRIAL, 'Current', 'checking', 0, 0),
  ('fa100000-0000-0000-0000-000000000002', :U_COMP,  'Current', 'checking', 0, 0),
  ('fa100000-0000-0000-0000-000000000003', :U_PREM,  'Current', 'checking', 0, 0),
  ('fa100000-0000-0000-0000-000000000004', :U_NONE,  'Current', 'checking', 0, 0),
  ('fa100000-0000-0000-0000-000000000005', :U_ENDED, 'Current', 'checking', 0, 0);

INSERT INTO public.transactions (id, user_id, account_id, description, amount, type, date) VALUES
  ('fa400000-0000-0000-0000-000000000004', :U_NONE,  'fa100000-0000-0000-0000-000000000004', 'Already here', -10.00, 'expense', DATE '2026-01-01'),
  ('fa400000-0000-0000-0000-000000000005', :U_ENDED, 'fa100000-0000-0000-0000-000000000005', 'Already here', -10.00, 'expense', DATE '2026-01-01');

-- Runs one statement as whoever calls it and says how it went: 'ok', or the
-- name in front of the error's first colon.
CREATE OR REPLACE FUNCTION public.zz_plan_spec_try(p_sql text) RETURNS text
LANGUAGE plpgsql AS $f$
BEGIN
  EXECUTE p_sql;
  RETURN 'ok';
EXCEPTION WHEN OTHERS THEN
  RETURN split_part(SQLERRM, ':', 1);
END
$f$;
GRANT EXECUTE ON FUNCTION public.zz_plan_spec_try(text) TO authenticated, service_role;

-- What Supabase grants and this harness does not: the cluster is built from
-- the migrations alone, so the two API roles own no privileges at all. Given
-- here for the tables this file touches and taken back at the end, so no
-- other file inherits them (widget-keys.test.sql asserts a role CANNOT read).
GRANT USAGE ON SCHEMA public TO authenticated, service_role;
-- As in production. The wipe's category trigger reads it as the person erasing.
GRANT SELECT ON public.users TO authenticated, service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.accounts, public.transactions, public.transaction_splits, public.categories, public.budgets, public.goals, public.goal_contributions, public.recurring_transactions, public.investments, public.investment_transactions, public.investment_events, public.investment_prices, public.import_rules, public.custom_reports, public.forecast_adjustments, public.user_preferences, public.suggestion_dismissals, public.dashboard_layouts, public.widget_preferences, public.notifications, public.deleted_feed_transactions
  TO authenticated, service_role;

SET ROLE authenticated;

-- ── (a) Every way of holding a plan still writes ────────────────────────────
SELECT set_config('request.jwt.claims', '{"sub":"clerk_plan_trial","role":"authenticated"}', false) IS NOT NULL AS as_trial;
SELECT
  public.requesting_user_holds_plan() AS a_trial_holds_a_plan_correct,
  public.zz_plan_spec_try($q$INSERT INTO public.transactions (id, user_id, account_id, description, amount, type, date)
    VALUES ('fa400000-0000-0000-0000-000000000011', 'fa000000-0000-0000-0000-000000000001', 'fa100000-0000-0000-0000-000000000001', 'Trial writes', -1.00, 'expense', DATE '2026-02-01')$q$) = 'ok'
    AS a_trial_inserts_correct,
  public.zz_plan_spec_try($q$UPDATE public.transactions SET description = 'Trial edits' WHERE id = 'fa400000-0000-0000-0000-000000000011'$q$) = 'ok'
    AS a_trial_updates_correct,
  public.zz_plan_spec_try($q$DELETE FROM public.transactions WHERE id = 'fa400000-0000-0000-0000-000000000011'$q$) = 'ok'
    AS a_trial_deletes_correct;

SELECT set_config('request.jwt.claims', '{"sub":"clerk_plan_comp","role":"authenticated"}', false) IS NOT NULL AS as_complimentary;
SELECT
  public.requesting_user_holds_plan() AS a_complimentary_holds_a_plan_correct,
  public.zz_plan_spec_try($q$INSERT INTO public.transactions (id, user_id, account_id, description, amount, type, date)
    VALUES ('fa400000-0000-0000-0000-000000000012', 'fa000000-0000-0000-0000-000000000002', 'fa100000-0000-0000-0000-000000000002', 'Comp writes', -1.00, 'expense', DATE '2026-02-01')$q$) = 'ok'
    AS a_complimentary_inserts_correct;

SELECT set_config('request.jwt.claims', '{"sub":"clerk_plan_prem","role":"authenticated"}', false) IS NOT NULL AS as_premium;
SELECT
  public.requesting_user_holds_plan() AS a_premium_holds_a_plan_correct,
  public.zz_plan_spec_try($q$INSERT INTO public.transactions (id, user_id, account_id, description, amount, type, date)
    VALUES ('fa400000-0000-0000-0000-000000000013', 'fa000000-0000-0000-0000-000000000003', 'fa100000-0000-0000-0000-000000000003', 'Premium writes', -1.00, 'expense', DATE '2026-02-01')$q$) = 'ok'
    AS a_premium_inserts_correct;

-- ── (b) No plan: reads everything, changes nothing, and is told why ─────────
SELECT set_config('request.jwt.claims', '{"sub":"clerk_plan_none","role":"authenticated"}', false) IS NOT NULL AS as_no_plan;
SELECT
  NOT public.requesting_user_holds_plan() AS b_no_plan_holds_none_correct,
  (SELECT count(*) FROM public.transactions) = 1 AS b_no_plan_still_reads_its_ledger_correct,
  (SELECT count(*) FROM public.accounts) = 1     AS b_no_plan_still_reads_its_accounts_correct;
SELECT
  public.zz_plan_spec_try($q$INSERT INTO public.transactions (id, user_id, account_id, description, amount, type, date)
    VALUES ('fa400000-0000-0000-0000-000000000014', 'fa000000-0000-0000-0000-000000000004', 'fa100000-0000-0000-0000-000000000004', 'Should not land', -1.00, 'expense', DATE '2026-02-01')$q$) = 'plan_required'
    AS b_insert_refused_by_name_correct,
  public.zz_plan_spec_try($q$UPDATE public.transactions SET description = 'Edited' WHERE id = 'fa400000-0000-0000-0000-000000000004'$q$) = 'plan_required'
    AS b_update_refused_by_name_correct,
  public.zz_plan_spec_try($q$DELETE FROM public.transactions WHERE id = 'fa400000-0000-0000-0000-000000000004'$q$) = 'plan_required'
    AS b_delete_refused_by_name_correct,
  public.zz_plan_spec_try($q$INSERT INTO public.accounts (id, user_id, name, type, balance, initial_balance)
    VALUES ('fa100000-0000-0000-0000-000000000014', 'fa000000-0000-0000-0000-000000000004', 'New', 'checking', 0, 0)$q$) = 'plan_required'
    AS b_new_account_refused_correct,
  public.zz_plan_spec_try($q$INSERT INTO public.budgets (user_id, name, amount, period) VALUES ('fa000000-0000-0000-0000-000000000004', 'B', 1, 'monthly')$q$) = 'plan_required'
    AS b_new_budget_refused_correct,
  public.zz_plan_spec_try($q$SELECT public.delete_transaction_atomic('fa400000-0000-0000-0000-000000000004', 'fa000000-0000-0000-0000-000000000004')$q$) = 'plan_required'
    AS b_write_rpc_refused_correct;
SELECT
  (SELECT description FROM public.transactions WHERE id = 'fa400000-0000-0000-0000-000000000004') = 'Already here'
    AS b_the_row_is_untouched;

-- ── (c) A trial past its end date is the same ───────────────────────────────
SELECT set_config('request.jwt.claims', '{"sub":"clerk_plan_ended","role":"authenticated"}', false) IS NOT NULL AS as_ended_trial;
SELECT
  NOT public.requesting_user_holds_plan() AS c_ended_trial_holds_none_correct,
  (SELECT count(*) FROM public.transactions) = 1 AS c_ended_trial_still_reads_correct,
  public.zz_plan_spec_try($q$UPDATE public.transactions SET description = 'Edited' WHERE id = 'fa400000-0000-0000-0000-000000000005'$q$) = 'plan_required'
    AS c_ended_trial_update_refused_correct;

-- ── (d) What is not ledger stays writable ───────────────────────────────────
SELECT
  public.zz_plan_spec_try($q$INSERT INTO public.user_preferences (user_id) VALUES ('fa000000-0000-0000-0000-000000000005') ON CONFLICT DO NOTHING$q$) = 'ok'
    AS d_preferences_still_writable_correct;

-- ── (e) The server is not held to it ────────────────────────────────────────
RESET ROLE;
SELECT set_config('request.jwt.claims', '{"role":"service_role"}', false) IS NOT NULL AS as_server;
SELECT
  public.zz_plan_spec_try($q$INSERT INTO public.transactions (id, user_id, account_id, description, amount, type, date)
    VALUES ('fa400000-0000-0000-0000-000000000015', 'fa000000-0000-0000-0000-000000000005', 'fa100000-0000-0000-0000-000000000005', 'Bank sync', -1.00, 'expense', DATE '2026-02-02')$q$) = 'ok'
    AS e_server_writes_for_a_lapsed_account_correct;
-- And as the role itself. In this harness it does not bypass row security (in
-- production it does), so the statement finds no row to change; what is
-- measured is that the plan trigger let it through rather than refusing it.
SET ROLE service_role;
SELECT
  public.zz_plan_spec_try($q$UPDATE public.transactions SET description = 'Bank sync, again' WHERE id = 'fa400000-0000-0000-0000-000000000015'$q$) = 'ok'
    AS e_service_role_is_not_refused_for_a_plan_correct;
RESET ROLE;

-- ── (f) Erasing is not editing ──────────────────────────────────────────────
SET ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"sub":"clerk_plan_ended","role":"authenticated"}', false) IS NOT NULL AS as_ended_trial_again;
SELECT (public.wipe_user_financial_data('DELETE EVERYTHING') ->> 'accounts')::int = 1 AS f_wipe_clears_a_lapsed_account_correct;
SELECT (SELECT count(*) FROM public.transactions) = 0 AS f_ledger_is_empty;
-- The flag was the wipe's own transaction's: the next statement is refused again.
SELECT
  public.zz_plan_spec_try($q$INSERT INTO public.accounts (id, user_id, name, type, balance, initial_balance)
    VALUES ('fa100000-0000-0000-0000-000000000016', 'fa000000-0000-0000-0000-000000000005', 'After wipe', 'checking', 0, 0)$q$) = 'plan_required'
    AS f_still_read_only_after_the_wipe_correct;

-- ── (g) Non-vacuous: the plan is the only thing that was missing ────────────
RESET ROLE;
SELECT set_config('request.jwt.claims', '', false) IS NOT NULL AS as_postgres;
INSERT INTO public.subscriptions (user_id, user_id_text, tier, status)
VALUES (:U_NONE, 'clerk_plan_none', 'pro', 'active');
SET ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"sub":"clerk_plan_none","role":"authenticated"}', false) IS NOT NULL AS as_no_plan_now_with_one;
SELECT
  public.zz_plan_spec_try($q$UPDATE public.transactions SET description = 'Edited' WHERE id = 'fa400000-0000-0000-0000-000000000004'$q$) = 'ok'
    AS g_same_update_succeeds_with_a_plan_correct;
-- Its own statement: a query does not see what a function it called has just
-- written, so asked in the same SELECT the row would still read as it was.
SELECT
  (SELECT description FROM public.transactions WHERE id = 'fa400000-0000-0000-0000-000000000004') = 'Edited'
    AS g_and_the_row_changed_correct;

RESET ROLE;
SELECT set_config('request.jwt.claims', '', false) IS NOT NULL AS claim_cleared_again;
DROP FUNCTION public.zz_plan_spec_try(text);
REVOKE ALL ON public.accounts, public.transactions, public.transaction_splits, public.categories, public.budgets, public.goals, public.goal_contributions, public.recurring_transactions, public.investments, public.investment_transactions, public.investment_events, public.investment_prices, public.import_rules, public.custom_reports, public.forecast_adjustments, public.user_preferences, public.suggestion_dismissals, public.dashboard_layouts, public.widget_preferences, public.notifications, public.deleted_feed_transactions
  FROM authenticated, service_role;
REVOKE USAGE ON SCHEMA public FROM authenticated, service_role;
