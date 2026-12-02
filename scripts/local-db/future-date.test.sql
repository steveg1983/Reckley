-- No transaction dated after today: the database's backstop.
--
-- 20261202120000_transactions_not_dated_after_today.sql puts one row trigger on
-- transactions. This file proves, against the real schema and as the role a
-- browser arrives as, that:
--
--   (a) today is accepted;
--   (b) tomorrow is accepted: the one day of tolerance for a clock ahead of
--       London;
--   (c) the day after tomorrow is refused, by name (`date_after_today`),
--       directly and through the write RPC the app uses;
--   (d) an update that leaves a date already after today alone is accepted,
--       so a row from before the rule can still be edited;
--   (e) an update that MOVES a date to after tomorrow is refused, and one
--       that moves a later date back to today is accepted;
--   (f) the server (service role) is not held to it;
--   (g) a restore is let through (owner, 2 Dec 2026): a restore chunk carrying
--       a row dated well after tomorrow is accepted as the browser's role, a
--       direct insert of the same date straight afterwards is still refused,
--       and the restore's flag does not outlive its own transaction.
--
-- Every date is stated relative to ledger_today(), so the proof holds on any
-- day it runs and needs no pinned clock (the migration has none, on purpose).
--
-- The checks run under `SET ROLE authenticated`. A superuser is exempt from the
-- trigger and from row security alike, so proofs run as postgres would pass
-- with the trigger deleted.
\set ON_ERROR_STOP on
\timing off

\set U_DATE '''fd000000-0000-0000-0000-000000000001'''
\set ACC    '''fd100000-0000-0000-0000-000000000001'''

-- ── Teardown ────────────────────────────────────────────────────────────────
RESET ROLE;
SELECT set_config('request.jwt.claims', '', false) IS NOT NULL AS claim_cleared;
DELETE FROM public.transactions        WHERE user_id = :U_DATE;
DELETE FROM public.financial_audit_log WHERE user_id = :U_DATE;
DELETE FROM public.users WHERE clerk_id = 'clerk_future_date';
DROP POLICY IF EXISTS zz_date_spec_server ON public.transactions;

-- ── One login, on its sign-up trial, so the plan guard lets it write ────────
INSERT INTO public.users (id, clerk_id, email) VALUES (:U_DATE, 'clerk_future_date', 'future-date@example.test');
INSERT INTO public.categories (id, user_id, name, type, level) VALUES
  ('fd200000-0000-0000-0000-000000000001', :U_DATE, 'Transfer', 'both', 'type');
INSERT INTO public.accounts (id, user_id, name, type, balance, initial_balance) VALUES
  (:ACC, :U_DATE, 'Current', 'checking', 0, 0);

-- A row dated after today from BEFORE the rule, written by the server (this
-- session is postgres: exempt), as legacy rows were.
INSERT INTO public.transactions (id, user_id, account_id, description, amount, type, date) VALUES
  ('fd400000-0000-0000-0000-000000000001', :U_DATE, :ACC, 'Legacy later row', -10.00, 'expense', public.ledger_today() + 30),
  ('fd400000-0000-0000-0000-000000000002', :U_DATE, :ACC, 'An ordinary row',  -10.00, 'expense', public.ledger_today() - 5);

SELECT
  public.ledger_today() = (now() AT TIME ZONE 'Europe/London')::date AS ledger_today_is_the_london_day_correct,
  (SELECT count(*) FROM public.transactions WHERE user_id = :U_DATE) = 2 AS seed_present;

-- Runs one statement as whoever calls it and says how it went: 'ok', or the
-- name in front of the error's first colon.
CREATE OR REPLACE FUNCTION public.zz_date_spec_try(p_sql text) RETURNS text
LANGUAGE plpgsql AS $f$
BEGIN
  EXECUTE p_sql;
  RETURN 'ok';
EXCEPTION WHEN OTHERS THEN
  RETURN split_part(SQLERRM, ':', 1);
END
$f$;
GRANT EXECUTE ON FUNCTION public.zz_date_spec_try(text) TO authenticated, service_role;

-- What Supabase grants and this harness does not: given for the tables this
-- file touches and taken back at the end, so no other file inherits them.
GRANT USAGE ON SCHEMA public TO authenticated, service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.accounts, public.transactions, public.categories
  TO authenticated, service_role;

SET ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"sub":"clerk_future_date","role":"authenticated"}', false) IS NOT NULL AS as_browser;

-- ── (a)-(c) Inserting ───────────────────────────────────────────────────────
SELECT
  public.zz_date_spec_try(format($q$INSERT INTO public.transactions (id, user_id, account_id, description, amount, type, date)
    VALUES ('fd400000-0000-0000-0000-000000000011', 'fd000000-0000-0000-0000-000000000001', 'fd100000-0000-0000-0000-000000000001', 'Today', -1.00, 'expense', %L)$q$,
    public.ledger_today())) = 'ok'
    AS a_today_is_accepted_correct,
  public.zz_date_spec_try(format($q$INSERT INTO public.transactions (id, user_id, account_id, description, amount, type, date)
    VALUES ('fd400000-0000-0000-0000-000000000012', 'fd000000-0000-0000-0000-000000000001', 'fd100000-0000-0000-0000-000000000001', 'Tomorrow', -1.00, 'expense', %L)$q$,
    public.ledger_today() + 1)) = 'ok'
    AS b_tomorrow_is_accepted_correct,
  public.zz_date_spec_try(format($q$INSERT INTO public.transactions (id, user_id, account_id, description, amount, type, date)
    VALUES ('fd400000-0000-0000-0000-000000000013', 'fd000000-0000-0000-0000-000000000001', 'fd100000-0000-0000-0000-000000000001', 'Day after', -1.00, 'expense', %L)$q$,
    public.ledger_today() + 2)) = 'date_after_today'
    AS c_the_day_after_is_refused_by_name_correct;

-- Through the RPC the app's add form uses, which runs as its caller.
SELECT
  public.zz_date_spec_try(format($q$SELECT public.create_transaction_atomic(jsonb_build_object(
      'user_id', 'fd000000-0000-0000-0000-000000000001',
      'account_id', 'fd100000-0000-0000-0000-000000000001',
      'description', 'Through the RPC',
      'amount', -1.00,
      'type', 'expense',
      'date', %L))$q$,
    public.ledger_today() + 2)) = 'date_after_today'
    AS c_the_rpc_is_refused_by_name_correct;

SELECT
  (SELECT count(*) FROM public.transactions WHERE user_id = 'fd000000-0000-0000-0000-000000000001' AND date > public.ledger_today() + 1) = 1
    AS c_nothing_after_tomorrow_was_written_but_the_legacy_row_correct;

-- ── (d) A legacy later date stands through an edit of anything else ─────────
SELECT
  public.zz_date_spec_try($q$UPDATE public.transactions SET description = 'Legacy, edited', category = NULL
    WHERE id = 'fd400000-0000-0000-0000-000000000001'$q$) = 'ok'
    AS d_editing_a_legacy_row_is_accepted_correct,
  -- Its own date named in the SET list, unchanged: still not a move.
  public.zz_date_spec_try($q$UPDATE public.transactions SET date = date, notes = 'kept'
    WHERE id = 'fd400000-0000-0000-0000-000000000001'$q$) = 'ok'
    AS d_restating_the_same_date_is_accepted_correct;

-- ── (e) Moving a date ───────────────────────────────────────────────────────
SELECT
  public.zz_date_spec_try(format($q$UPDATE public.transactions SET date = %L WHERE id = 'fd400000-0000-0000-0000-000000000002'$q$,
    public.ledger_today() + 3)) = 'date_after_today'
    AS e_moving_a_row_after_tomorrow_is_refused_correct,
  public.zz_date_spec_try(format($q$UPDATE public.transactions SET date = %L WHERE id = 'fd400000-0000-0000-0000-000000000001'$q$,
    public.ledger_today() + 31)) = 'date_after_today'
    AS e_moving_a_legacy_row_further_out_is_refused_correct,
  public.zz_date_spec_try(format($q$UPDATE public.transactions SET date = %L WHERE id = 'fd400000-0000-0000-0000-000000000001'$q$,
    public.ledger_today())) = 'ok'
    AS e_moving_a_legacy_row_back_to_today_is_accepted_correct;

-- ── (g) A restore is let through ────────────────────────────────────────────
-- One chunk through the restore's own RPC, as the browser posts it. This login
-- already holds rows: the restore refuses a non-empty login only on its
-- `accounts` chunk, which is part of what the migration's header says plainly.
SELECT
  public.zz_date_spec_try(format($q$SELECT public.restore_user_chunk('transactions', jsonb_build_array(jsonb_build_object(
      'id', 'fd400000-0000-0000-0000-000000000031',
      'account_id', 'fd100000-0000-0000-0000-000000000001',
      'description', 'Restored later row',
      'amount', -12.00,
      'type', 'expense',
      'date', %L)))$q$,
    public.ledger_today() + 40)) = 'ok'
    AS g_a_restore_chunk_dated_after_tomorrow_is_accepted_correct;

-- Its own statement, so its own transaction: what the restore set is gone.
SELECT
  coalesce(current_setting('reckley.restoring', true), '') = '' AS g_the_flag_did_not_leak_correct,
  (SELECT date FROM public.transactions WHERE id = 'fd400000-0000-0000-0000-000000000031') = public.ledger_today() + 40
    AS g_the_restored_row_kept_its_date_correct;

SELECT
  public.zz_date_spec_try(format($q$INSERT INTO public.transactions (id, user_id, account_id, description, amount, type, date)
    VALUES ('fd400000-0000-0000-0000-000000000032', 'fd000000-0000-0000-0000-000000000001', 'fd100000-0000-0000-0000-000000000001', 'Not a restore', -1.00, 'expense', %L)$q$,
    public.ledger_today() + 40)) = 'date_after_today'
    AS g_a_direct_insert_of_the_same_date_is_still_refused_correct;

-- ── (f) The server is not held to it ────────────────────────────────────────
-- In production the service role bypasses row security; in this harness it
-- does not, and no policy names it, so it could reach no row at all. A policy
-- for it alone, for the length of this file, stands in for that bypass while
-- leaving the role exactly as the trigger sees it (`current_user =
-- 'service_role'`, no BYPASSRLS): what is measured is the trigger's own test
-- of the role, where the same insert from the browser was refused in (c).
RESET ROLE;
CREATE POLICY zz_date_spec_server ON public.transactions FOR ALL TO service_role USING (true) WITH CHECK (true);
SELECT set_config('request.jwt.claims', '{"role":"service_role"}', false) IS NOT NULL AS as_server;
SET ROLE service_role;
SELECT
  public.zz_date_spec_try(format($q$INSERT INTO public.transactions (id, user_id, account_id, description, amount, type, date)
    VALUES ('fd400000-0000-0000-0000-000000000021', 'fd000000-0000-0000-0000-000000000001', 'fd100000-0000-0000-0000-000000000001', 'Feed row', -1.00, 'expense', %L)$q$,
    public.ledger_today() + 2)) = 'ok'
    AS f_service_role_is_not_refused_correct;

RESET ROLE;
DROP POLICY zz_date_spec_server ON public.transactions;
SELECT set_config('request.jwt.claims', '', false) IS NOT NULL AS claim_cleared_again;
DELETE FROM public.transactions        WHERE user_id = :U_DATE;
DELETE FROM public.financial_audit_log WHERE user_id = :U_DATE;
DELETE FROM public.accounts            WHERE user_id = :U_DATE;
DELETE FROM public.categories          WHERE user_id = :U_DATE;
DELETE FROM public.users               WHERE id = :U_DATE;
DROP FUNCTION public.zz_date_spec_try(text);
REVOKE ALL ON public.accounts, public.transactions, public.categories FROM authenticated, service_role;
REVOKE USAGE ON SCHEMA public FROM authenticated, service_role;
