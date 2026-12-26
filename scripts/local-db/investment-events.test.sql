-- Dividends taken as shares, and share splits: what the table admits.
--
-- 20261204150000_dividends_and_splits.sql widens investment_events.kind and
-- adds split_from. This file proves, against the real schema and as the role
-- a browser arrives as, that:
--
--   (a) the three kinds from before are still accepted, with no split_from;
--   (b) a reinvested dividend is accepted;
--   (c) a split is accepted with both sides of its ratio, no price, no amount;
--   (d) a split without its old side is refused, and so is one with a zero
--       old side, an amount, or a price;
--   (e) any other kind that names a split_from is refused;
--   (f) a word that is not a kind is still refused;
--   (g) another login's account is still refused by row security: widening
--       the kinds widened nothing else.
--   (h) a trade may carry the rate it was struck at
--       (20261226120000_trade_fx_rate.sql), which must be above zero, and a
--       split may not.
--
-- Every check is asked with `IS NOT DISTINCT FROM`, so an answer that comes
-- back NULL reads false instead of printing an empty cell.
--
-- The checks run under `SET ROLE authenticated`: a superuser is exempt from
-- row security, so (g) run as postgres would pass with the policies deleted.
\set ON_ERROR_STOP on
\timing off

\set U_INV   '''1e000000-0000-0000-0000-000000000001'''
\set U_OTHER '''1e000000-0000-0000-0000-000000000002'''
\set ACC     '''1e100000-0000-0000-0000-000000000001'''
\set ACC_OTHER '''1e100000-0000-0000-0000-000000000002'''

-- ── Teardown ────────────────────────────────────────────────────────────────
RESET ROLE;
SELECT set_config('request.jwt.claims', '', false) IS NOT NULL AS claim_cleared;
DELETE FROM public.investment_events   WHERE user_id IN (:U_INV, :U_OTHER);
DELETE FROM public.financial_audit_log WHERE user_id IN (:U_INV, :U_OTHER);
DELETE FROM public.accounts            WHERE user_id IN (:U_INV, :U_OTHER);
DELETE FROM public.users WHERE clerk_id IN ('clerk_inv_events', 'clerk_inv_events_other');

-- ── Two logins, each on its sign-up trial, each with a portfolio ────────────
INSERT INTO public.users (id, clerk_id, email) VALUES
  (:U_INV,   'clerk_inv_events',       'inv-events@example.test'),
  (:U_OTHER, 'clerk_inv_events_other', 'inv-events-other@example.test');
INSERT INTO public.accounts (id, user_id, name, type, balance, initial_balance) VALUES
  (:ACC,       :U_INV,   'Portfolio',       'investment', 0, 0),
  (:ACC_OTHER, :U_OTHER, 'Other portfolio', 'investment', 0, 0);

-- Runs one statement as whoever calls it and says how it went: 'ok', or the
-- SQLSTATE it was refused with.
CREATE OR REPLACE FUNCTION public.zz_inv_spec_try(p_sql text) RETURNS text
LANGUAGE plpgsql AS $f$
BEGIN
  EXECUTE p_sql;
  RETURN 'ok';
EXCEPTION WHEN OTHERS THEN
  RETURN SQLSTATE;
END
$f$;
GRANT EXECUTE ON FUNCTION public.zz_inv_spec_try(text) TO authenticated;

-- What Supabase grants and this harness does not, for the length of this file.
GRANT USAGE ON SCHEMA public TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.investment_events TO authenticated;
GRANT SELECT ON public.accounts TO authenticated;

SET ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"sub":"clerk_inv_events","role":"authenticated"}', false) IS NOT NULL AS as_browser;

-- One event of the caller's own, in the caller's own portfolio.
CREATE OR REPLACE FUNCTION pg_temp.own_event(p_kind text, p_quantity text, p_price text, p_amount text, p_split_from text)
RETURNS text LANGUAGE sql AS $f$
  SELECT public.zz_inv_spec_try(format(
    $q$INSERT INTO public.investment_events
         (user_id, account_id, symbol, security_name, event_date, kind, quantity, price, amount, currency, source, split_from)
       VALUES ('1e000000-0000-0000-0000-000000000001', '1e100000-0000-0000-0000-000000000001',
               'TEST', 'Test security', DATE '2026-01-05', %L, %s, %s, %s, 'GBP', 'manual', %s)$q$,
    p_kind, p_quantity, p_price, p_amount, p_split_from))
$f$;

SELECT
  pg_temp.own_event('buy',       '10', '2.50', '25.00', 'NULL') IS NOT DISTINCT FROM 'ok' AS a_a_buy_is_accepted_correct,
  pg_temp.own_event('sell',      '4',  '3.00', '12.00', 'NULL') IS NOT DISTINCT FROM 'ok' AS a_a_sale_is_accepted_correct,
  pg_temp.own_event('write_off', '1',  'NULL', '0',     'NULL') IS NOT DISTINCT FROM 'ok' AS a_a_write_off_is_accepted_correct;

SELECT
  pg_temp.own_event('reinvest', '0.5', '4.00', '2.00', 'NULL') IS NOT DISTINCT FROM 'ok' AS b_a_reinvested_dividend_is_accepted_correct;

SELECT
  pg_temp.own_event('split', '2', 'NULL', '0', '1')  IS NOT DISTINCT FROM 'ok' AS c_a_two_for_one_split_is_accepted_correct,
  pg_temp.own_event('split', '1', 'NULL', '0', '10') IS NOT DISTINCT FROM 'ok' AS c_a_one_for_ten_consolidation_is_accepted_correct;

SELECT
  pg_temp.own_event('split', '2', 'NULL', '0',    'NULL') IS NOT DISTINCT FROM '23514' AS d_a_split_without_its_old_side_is_refused_correct,
  pg_temp.own_event('split', '2', 'NULL', '0',    '0')    IS NOT DISTINCT FROM '23514' AS d_a_split_from_zero_is_refused_correct,
  pg_temp.own_event('split', '2', 'NULL', '5.00', '1')    IS NOT DISTINCT FROM '23514' AS d_a_split_with_an_amount_is_refused_correct,
  pg_temp.own_event('split', '2', '1.00', '0',    '1')    IS NOT DISTINCT FROM '23514' AS d_a_split_with_a_price_is_refused_correct;

SELECT
  pg_temp.own_event('buy',      '10',  '2.50', '25.00', '1') IS NOT DISTINCT FROM '23514' AS e_a_buy_naming_a_split_is_refused_correct,
  pg_temp.own_event('reinvest', '0.5', '4.00', '2.00',  '1') IS NOT DISTINCT FROM '23514' AS e_a_reinvestment_naming_a_split_is_refused_correct;

SELECT
  pg_temp.own_event('dividend', '1', '1.00', '1.00', 'NULL') IS NOT DISTINCT FROM '23514' AS f_a_word_that_is_not_a_kind_is_refused_correct;

-- (g) The other login's user id and portfolio: row security, not the CHECK.
SELECT
  public.zz_inv_spec_try(
    $q$INSERT INTO public.investment_events
         (user_id, account_id, symbol, security_name, event_date, kind, quantity, price, amount, currency, source, split_from)
       VALUES ('1e000000-0000-0000-0000-000000000002', '1e100000-0000-0000-0000-000000000002',
               'TEST', 'Test security', DATE '2026-01-05', 'split', 2, NULL, 0, 'GBP', 'manual', 1)$q$)
    IS NOT DISTINCT FROM '42501' AS g_another_logins_split_is_refused_by_row_security_correct;

-- (h) Refusals only reach the table's CHECK; the accepted one is taken back so
-- the count below still counts the six.
CREATE OR REPLACE FUNCTION pg_temp.rated_event(p_kind text, p_amount text, p_split_from text, p_rate text)
RETURNS text LANGUAGE sql AS $f$
  SELECT public.zz_inv_spec_try(format(
    $q$INSERT INTO public.investment_events
         (user_id, account_id, symbol, security_name, event_date, kind, quantity, price, amount, currency, source, split_from, fx_rate)
       VALUES ('1e000000-0000-0000-0000-000000000001', '1e100000-0000-0000-0000-000000000001',
               'RATED', 'Test security', DATE '2026-01-06', %L, 2, NULL, %s, 'GBP', 'manual', %s, %s)$q$,
    p_kind, p_amount, p_split_from, p_rate))
$f$;
SELECT
  pg_temp.rated_event('buy',   '75.00', 'NULL', '0.7512345678') IS NOT DISTINCT FROM 'ok'    AS h_a_buy_with_a_rate_is_accepted_correct,
  pg_temp.rated_event('buy',   '75.00', 'NULL', '0')            IS NOT DISTINCT FROM '23514' AS h_a_rate_of_zero_is_refused_correct,
  pg_temp.rated_event('split', '0',     '1',    '0.75')         IS NOT DISTINCT FROM '23514' AS h_a_split_with_a_rate_is_refused_correct;
SELECT
  (SELECT fx_rate FROM public.investment_events WHERE symbol = 'RATED') IS NOT DISTINCT FROM 0.7512345678
    AS h_the_rate_is_kept_to_ten_places_correct;
DELETE FROM public.investment_events WHERE symbol = 'RATED';

SELECT
  (SELECT count(*) FROM public.investment_events) IS NOT DISTINCT FROM 6::bigint
    AS exactly_the_six_accepted_rows_are_visible_correct,
  (SELECT count(*) FROM public.investment_events WHERE kind = 'split' AND split_from IS NOT NULL) IS NOT DISTINCT FROM 2::bigint
    AS both_splits_kept_their_old_side_correct;

-- ── Teardown ────────────────────────────────────────────────────────────────
RESET ROLE;
SELECT set_config('request.jwt.claims', '', false) IS NOT NULL AS claim_cleared_again;
DELETE FROM public.investment_events   WHERE user_id IN (:U_INV, :U_OTHER);
DELETE FROM public.financial_audit_log WHERE user_id IN (:U_INV, :U_OTHER);
DELETE FROM public.accounts            WHERE user_id IN (:U_INV, :U_OTHER);
DELETE FROM public.users               WHERE id IN (:U_INV, :U_OTHER);
DROP FUNCTION public.zz_inv_spec_try(text);
REVOKE ALL ON public.investment_events FROM authenticated;
REVOKE SELECT ON public.accounts FROM authenticated;
REVOKE USAGE ON SCHEMA public FROM authenticated;
