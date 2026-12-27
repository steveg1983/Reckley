-- Trades and past prices survive a backup, and go when everything goes.
--
-- 20261227120000_backup_carries_trades_and_prices.sql gives restore_user_chunk
-- a branch for each table and makes the wipe delete past prices. This file
-- proves, against the real schema and as the role a browser arrives as, that:
--
--   (a) the wipe takes the trades (with their account) and the past prices,
--       and takes nobody else's;
--   (b) a backup's rows go back in column for column: a buy with its rate, a
--       reinvested dividend, a sale and a split, with the times they were
--       recorded, because same-day trades are read in that order;
--   (c) the restored rows belong to whoever restores, whatever the file says;
--   (d) a price already held for a share and day gives way to the file's, so
--       a login erased before this migration can still be restored into;
--   (e) an account with no plan is refused by name.
--
-- Every check is asked with `IS NOT DISTINCT FROM`, so an answer that comes
-- back NULL reads false instead of printing an empty cell.
\set ON_ERROR_STOP on
\timing off

\set U_OWN   '''1f000000-0000-0000-0000-000000000001'''
\set U_OTHER '''1f000000-0000-0000-0000-000000000002'''

-- ── Teardown ────────────────────────────────────────────────────────────────
RESET ROLE;
SELECT set_config('request.jwt.claims', '', false) IS NOT NULL AS claim_cleared;
DELETE FROM public.financial_audit_log WHERE user_id IN (:U_OWN, :U_OTHER);
DELETE FROM public.users WHERE clerk_id LIKE 'clerk_backup_inv_%';

-- ── Two logins, each with a portfolio and a history ─────────────────────────
INSERT INTO public.users (id, clerk_id, email) VALUES
  (:U_OWN,   'clerk_backup_inv_own',   'backup-inv-own@example.test'),
  (:U_OTHER, 'clerk_backup_inv_other', 'backup-inv-other@example.test');
INSERT INTO public.accounts (id, user_id, name, type, balance, initial_balance) VALUES
  ('1f100000-0000-0000-0000-000000000001', :U_OWN,   'Portfolio',       'investment', 0, 0),
  ('1f100000-0000-0000-0000-000000000002', :U_OTHER, 'Other portfolio', 'investment', 0, 0);

INSERT INTO public.investment_events
  (id, user_id, account_id, symbol, security_name, event_date, kind, quantity, price, fees, amount, currency, source, source_ref, split_from, fx_rate, created_at, updated_at) VALUES
  ('1f200000-0000-0000-0000-000000000001', :U_OWN, '1f100000-0000-0000-0000-000000000001', 'TEST', 'Test security', '2026-01-05', 'buy',      100.12345678, 1.23456789, 9.99, 133.60, 'GBP', 'import', 'spec:1', NULL, 0.7512345678, '2026-01-05 09:00+00', '2026-01-05 09:00+00'),
  ('1f200000-0000-0000-0000-000000000002', :U_OWN, '1f100000-0000-0000-0000-000000000001', 'TEST', 'Test security', '2026-02-05', 'reinvest', 2, 1.5, NULL, 3.00, 'GBP', 'manual', NULL, NULL, NULL, '2026-02-05 09:00+00', '2026-02-05 09:00+00'),
  ('1f200000-0000-0000-0000-000000000003', :U_OWN, '1f100000-0000-0000-0000-000000000001', 'TEST', 'Test security', '2026-03-05', 'split',    1, NULL, NULL, 0, 'GBP', 'manual', NULL, 3, NULL, '2026-03-05 09:00+00', '2026-03-05 09:00+00'),
  ('1f200000-0000-0000-0000-000000000004', :U_OWN, '1f100000-0000-0000-0000-000000000001', 'TEST', 'Test security', '2026-03-05', 'sell',     0.04115226, 3.6, 0, 0.15, 'GBP', 'manual', NULL, NULL, NULL, '2026-03-05 09:01+00', '2026-03-05 09:01+00'),
  ('1f200000-0000-0000-0000-000000000009', :U_OTHER, '1f100000-0000-0000-0000-000000000002', 'TEST', 'Test security', '2026-01-05', 'buy', 1, 1, NULL, 1, 'GBP', 'manual', NULL, NULL, NULL, now(), now());
INSERT INTO public.investment_prices (id, user_id, symbol, price_date, price, currency, source, created_at, updated_at) VALUES
  ('1f300000-0000-0000-0000-000000000001', :U_OWN,   'TEST', '2026-01-05', 1.23456789, 'USD', 'trade', '2026-01-05 09:00+00', '2026-01-05 09:00+00'),
  ('1f300000-0000-0000-0000-000000000002', :U_OWN,   'TEST', '2026-01-06', 1.25,       'USD', 'quote', '2026-01-06 09:00+00', '2026-01-06 09:00+00'),
  ('1f300000-0000-0000-0000-000000000009', :U_OTHER, 'TEST', '2026-01-05', 7,          'GBP', 'quote', now(), now());

-- The file: whole rows as the app's export reads them.
CREATE TABLE public.zz_backup_inv_file AS
SELECT 'accounts' AS entity, jsonb_agg(to_jsonb(a) ORDER BY a.id) AS rows FROM public.accounts a WHERE a.user_id = :U_OWN
UNION ALL
SELECT 'investment_events', jsonb_agg(to_jsonb(e) ORDER BY e.id) FROM public.investment_events e WHERE e.user_id = :U_OWN
UNION ALL
SELECT 'investment_prices', jsonb_agg(to_jsonb(p) ORDER BY p.id) FROM public.investment_prices p WHERE p.user_id = :U_OWN;
SELECT
  (SELECT jsonb_array_length(rows) FROM public.zz_backup_inv_file WHERE entity = 'investment_events') IS NOT DISTINCT FROM 4
    AS seed_present;

-- Runs one statement as whoever calls it: 'ok', or the name in front of the
-- error's first colon, or the constraint or SQLSTATE it named.
CREATE OR REPLACE FUNCTION public.zz_backup_inv_try(p_sql text) RETURNS text
LANGUAGE plpgsql AS $f$
DECLARE
  v_constraint text;
BEGIN
  EXECUTE p_sql;
  RETURN 'ok';
EXCEPTION WHEN OTHERS THEN
  GET STACKED DIAGNOSTICS v_constraint = CONSTRAINT_NAME;
  IF SQLSTATE = '42501' THEN RETURN SQLSTATE; END IF;
  RETURN COALESCE(NULLIF(v_constraint, ''), split_part(SQLERRM, ':', 1));
END
$f$;
GRANT EXECUTE ON FUNCTION public.zz_backup_inv_try(text) TO authenticated;

-- What Supabase grants and this harness does not, taken back at the end.
GRANT USAGE ON SCHEMA public TO authenticated;
GRANT SELECT ON public.zz_backup_inv_file TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.accounts, public.transactions, public.categories,
  public.budgets, public.goals, public.investments, public.custom_reports, public.suggestion_dismissals,
  public.forecast_adjustments, public.dashboard_layouts, public.widget_preferences, public.notifications,
  public.investment_events, public.investment_prices
  TO authenticated;

SET ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"sub":"clerk_backup_inv_own","role":"authenticated"}', false) IS NOT NULL AS as_owner;

-- ── (a) The wipe takes both ─────────────────────────────────────────────────
SELECT public.zz_backup_inv_try($q$SELECT public.wipe_user_financial_data('DELETE EVERYTHING')$q$)
  IS NOT DISTINCT FROM 'ok' AS a_the_wipe_runs_correct;
SELECT
  (SELECT count(*) FROM public.investment_events) IS NOT DISTINCT FROM 0::bigint AS a_the_wipe_took_the_trades_correct,
  (SELECT count(*) FROM public.investment_prices) IS NOT DISTINCT FROM 0::bigint AS a_the_wipe_took_the_past_prices_correct;

-- ── (d) A price left behind by an erase from before this migration ──────────
SELECT public.zz_backup_inv_try($q$INSERT INTO public.investment_prices (user_id, symbol, price_date, price, currency, source)
  VALUES ('1f000000-0000-0000-0000-000000000001', 'TEST', '2026-01-05', 99, 'GBP', 'manual')$q$)
  IS NOT DISTINCT FROM 'ok' AS d_an_old_price_is_in_the_way_present;

-- ── (b) The file goes back ──────────────────────────────────────────────────
SELECT
  public.restore_user_chunk('accounts', (SELECT rows FROM public.zz_backup_inv_file WHERE entity = 'accounts'))
    IS NOT DISTINCT FROM 1::bigint AS b_the_account_is_restored;
SELECT
  public.restore_user_chunk('investment_events', (SELECT rows FROM public.zz_backup_inv_file WHERE entity = 'investment_events'))
    IS NOT DISTINCT FROM 4::bigint AS b_four_trades_restored,
  public.restore_user_chunk('investment_prices', (SELECT rows FROM public.zz_backup_inv_file WHERE entity = 'investment_prices'))
    IS NOT DISTINCT FROM 2::bigint AS b_two_prices_restored;
SELECT
  (SELECT jsonb_agg(to_jsonb(e) ORDER BY e.id) FROM public.investment_events e)
    IS NOT DISTINCT FROM (SELECT rows FROM public.zz_backup_inv_file WHERE entity = 'investment_events')
    AS b_every_column_of_every_trade_match,
  (SELECT jsonb_agg(to_jsonb(p) - 'id' ORDER BY p.price_date) FROM public.investment_prices p)
    IS NOT DISTINCT FROM (SELECT jsonb_agg(r - 'id' ORDER BY r->>'price_date')
                            FROM public.zz_backup_inv_file f, jsonb_array_elements(f.rows) r
                           WHERE f.entity = 'investment_prices')
    AS d_the_files_price_wins_and_every_column_match;

-- ── (c) Whoever restores owns the rows ───────────────────────────────────────
SELECT
  public.zz_backup_inv_try($q$SELECT public.restore_user_chunk('investment_prices', jsonb_build_array(jsonb_build_object(
      'id', '1f300000-0000-0000-0000-000000000011', 'user_id', '1f000000-0000-0000-0000-000000000002',
      'symbol', 'MINE', 'price_date', '2026-01-07', 'price', 2, 'currency', 'GBP', 'source', 'manual',
      'created_at', '2026-01-07T09:00:00Z', 'updated_at', '2026-01-07T09:00:00Z')))$q$)
    IS NOT DISTINCT FROM 'ok' AS c_a_file_from_another_login_restores_correct;
SELECT
  (SELECT user_id FROM public.investment_prices WHERE symbol = 'MINE')
    IS NOT DISTINCT FROM '1f000000-0000-0000-0000-000000000001'::uuid
    AS c_the_caller_owns_what_it_restored_correct;

-- ── (e) No plan ─────────────────────────────────────────────────────────────
RESET ROLE;
DELETE FROM public.subscriptions WHERE user_id = :U_OWN;
SET ROLE authenticated;
SELECT
  public.zz_backup_inv_try($q$SELECT public.restore_user_chunk('investment_events',
      (SELECT rows FROM public.zz_backup_inv_file WHERE entity = 'investment_events'))$q$)
    IS NOT DISTINCT FROM 'plan_required' AS e_no_plan_is_refused_by_name_correct;

-- ── The other login lost nothing ────────────────────────────────────────────
RESET ROLE;
SELECT
  (SELECT count(*) FROM public.investment_events WHERE user_id = :U_OTHER) IS NOT DISTINCT FROM 1::bigint
    AS a_the_other_logins_trade_untouched,
  (SELECT price FROM public.investment_prices WHERE user_id = :U_OTHER) IS NOT DISTINCT FROM 7::numeric
    AS a_the_other_logins_price_untouched;

-- ── Teardown ────────────────────────────────────────────────────────────────
SELECT set_config('request.jwt.claims', '', false) IS NOT NULL AS claim_cleared_again;
-- Not the two investment tables: a migration grants those, and the wipe other
-- files run needs them.
REVOKE SELECT, INSERT, UPDATE, DELETE ON public.accounts, public.transactions, public.categories,
  public.budgets, public.goals, public.investments, public.custom_reports, public.suggestion_dismissals,
  public.forecast_adjustments, public.dashboard_layouts, public.widget_preferences, public.notifications
  FROM authenticated;
REVOKE USAGE ON SCHEMA public FROM authenticated;
DROP FUNCTION public.zz_backup_inv_try(text);
DROP TABLE public.zz_backup_inv_file;
DELETE FROM public.financial_audit_log WHERE user_id IN (:U_OWN, :U_OTHER);
DELETE FROM public.users WHERE clerk_id LIKE 'clerk_backup_inv_%';
