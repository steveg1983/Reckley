-- Where a transaction came from: 20261203090000_transaction_origin.sql.
--
-- Proves, against the real schema and as the role a browser arrives as, that:
--
--   (a) the app's write RPC stores an 'expected' row with the occurrence it
--       remembers, item or pattern, and moves the balance exactly as before;
--   (b) a row that says nothing about its origin is stored with NULL in all
--       four columns: unknown, never guessed;
--   (c) the shape is held by the database: an origin it does not know, an
--       'expected' row that names no occurrence or names two, and another
--       origin that names one, are each refused by name;
--   (d) a row written before the columns existed reads NULL, untouched;
--   (e) a restore chunk carries the four columns through unchanged.
--
-- The checks run under `SET ROLE authenticated`: a superuser is exempt from
-- row security and the plan guard, so a proof run as postgres would pass
-- with them deleted.
\set ON_ERROR_STOP on
\timing off

\set U_ORIGIN '''0a000000-0000-0000-0000-000000000001'''
\set ACC      '''0a100000-0000-0000-0000-000000000001'''

-- ── Teardown ────────────────────────────────────────────────────────────────
RESET ROLE;
SELECT set_config('request.jwt.claims', '', false) IS NOT NULL AS claim_cleared;
DELETE FROM public.transactions        WHERE user_id = :U_ORIGIN;
DELETE FROM public.financial_audit_log WHERE user_id = :U_ORIGIN;
DELETE FROM public.accounts            WHERE user_id = :U_ORIGIN;
DELETE FROM public.users WHERE clerk_id = 'clerk_transaction_origin';

-- ── One login, on its sign-up trial, so the plan guard lets it write ────────
INSERT INTO public.users (id, clerk_id, email) VALUES (:U_ORIGIN, 'clerk_transaction_origin', 'transaction-origin@example.test');
INSERT INTO public.accounts (id, user_id, name, type, balance, initial_balance) VALUES
  (:ACC, :U_ORIGIN, 'Current', 'checking', 0, 0);

-- (d) A row from before: written as the server wrote rows then, saying nothing.
INSERT INTO public.transactions (id, user_id, account_id, description, amount, type, date) VALUES
  ('0a400000-0000-0000-0000-000000000001', :U_ORIGIN, :ACC, 'An older row', -10.00, 'expense', public.ledger_today() - 30);
UPDATE public.accounts SET balance = -10.00 WHERE id = :ACC;

CREATE OR REPLACE FUNCTION public.zz_origin_spec_try(p_sql text) RETURNS text
LANGUAGE plpgsql AS $f$
BEGIN
  EXECUTE p_sql;
  RETURN 'ok';
EXCEPTION WHEN OTHERS THEN
  RETURN coalesce(nullif((SELECT substring(SQLERRM FROM 'constraint "([a-z_]+)"')), ''), split_part(SQLERRM, ':', 1));
END
$f$;
GRANT EXECUTE ON FUNCTION public.zz_origin_spec_try(text) TO authenticated;

GRANT USAGE ON SCHEMA public TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.accounts, public.transactions TO authenticated;

SET ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"sub":"clerk_transaction_origin","role":"authenticated"}', false) IS NOT NULL AS as_browser;

-- ── (a) Through the RPC the app's writer uses ───────────────────────────────
SELECT
  public.zz_origin_spec_try(format($q$SELECT public.create_transaction_atomic(jsonb_build_object(
      'id', '0a400000-0000-0000-0000-000000000011',
      'user_id', '0a000000-0000-0000-0000-000000000001',
      'account_id', '0a100000-0000-0000-0000-000000000001',
      'description', 'Window cleaner',
      'amount', -20.00,
      'type', 'expense',
      'date', %L,
      'origin', 'expected',
      'origin_expected_item_id', '0a500000-0000-0000-0000-000000000001',
      'origin_occurrence_date', %L))$q$,
    public.ledger_today() - 2, public.ledger_today() - 3)) = 'ok'
    AS a_an_item_entry_is_stored_correct,
  public.zz_origin_spec_try(format($q$SELECT public.create_transaction_atomic(jsonb_build_object(
      'id', '0a400000-0000-0000-0000-000000000012',
      'user_id', '0a000000-0000-0000-0000-000000000001',
      'account_id', '0a100000-0000-0000-0000-000000000001',
      'description', 'ENERGY CO',
      'amount', -60.00,
      'type', 'expense',
      'date', %L,
      'origin', 'expected',
      'origin_pattern_subject', 'out::energy co',
      'origin_occurrence_date', %L))$q$,
    public.ledger_today(), public.ledger_today() - 1)) = 'ok'
    AS a_a_pattern_entry_is_stored_correct;

SELECT
  (SELECT row(origin, origin_expected_item_id::text, origin_pattern_subject, origin_occurrence_date = public.ledger_today() - 3)::text
     FROM public.transactions WHERE id = '0a400000-0000-0000-0000-000000000011')
    = '(expected,0a500000-0000-0000-0000-000000000001,,t)' AS a_the_item_occurrence_is_remembered_correct,
  (SELECT row(origin, origin_expected_item_id::text, origin_pattern_subject, origin_occurrence_date = public.ledger_today() - 1)::text
     FROM public.transactions WHERE id = '0a400000-0000-0000-0000-000000000012')
    = '(expected,,"out::energy co",t)' AS a_the_pattern_occurrence_is_remembered_correct,
  (SELECT balance FROM public.accounts WHERE id = '0a100000-0000-0000-0000-000000000001') = -90.00
    AS a_the_balance_moved_by_the_amounts_alone_correct;

-- ── (b) Saying nothing is unknown ───────────────────────────────────────────
SELECT
  public.zz_origin_spec_try(format($q$SELECT public.create_transaction_atomic(jsonb_build_object(
      'id', '0a400000-0000-0000-0000-000000000013',
      'user_id', '0a000000-0000-0000-0000-000000000001',
      'account_id', '0a100000-0000-0000-0000-000000000001',
      'description', 'Typed, origin unsaid',
      'amount', -1.00,
      'type', 'expense',
      'date', %L))$q$,
    public.ledger_today())) = 'ok'
    AS b_a_row_that_says_nothing_is_stored_correct;
SELECT
  (SELECT origin IS NULL AND origin_expected_item_id IS NULL AND origin_pattern_subject IS NULL AND origin_occurrence_date IS NULL
     FROM public.transactions WHERE id = '0a400000-0000-0000-0000-000000000013')
    AS b_its_origin_is_unknown_correct;

-- ── (c) The shape is the database's to hold ─────────────────────────────────
SELECT
  public.zz_origin_spec_try($q$INSERT INTO public.transactions (user_id, account_id, description, amount, type, date, origin)
    VALUES ('0a000000-0000-0000-0000-000000000001', '0a100000-0000-0000-0000-000000000001', 'x', -1.00, 'expense', current_date - 1, 'guessed')$q$)
    = 'transactions_origin_known' AS c_an_unknown_origin_is_refused_correct,
  public.zz_origin_spec_try($q$INSERT INTO public.transactions (user_id, account_id, description, amount, type, date, origin, origin_expected_item_id)
    VALUES ('0a000000-0000-0000-0000-000000000001', '0a100000-0000-0000-0000-000000000001', 'x', -1.00, 'expense', current_date - 1, 'expected', '0a500000-0000-0000-0000-000000000001')$q$)
    = 'transactions_origin_occurrence' AS c_expected_without_its_date_is_refused_correct,
  public.zz_origin_spec_try($q$INSERT INTO public.transactions (user_id, account_id, description, amount, type, date, origin, origin_occurrence_date)
    VALUES ('0a000000-0000-0000-0000-000000000001', '0a100000-0000-0000-0000-000000000001', 'x', -1.00, 'expense', current_date - 1, 'expected', current_date - 1)$q$)
    = 'transactions_origin_occurrence' AS c_expected_naming_no_occurrence_is_refused_correct,
  public.zz_origin_spec_try($q$INSERT INTO public.transactions (user_id, account_id, description, amount, type, date, origin, origin_expected_item_id, origin_pattern_subject, origin_occurrence_date)
    VALUES ('0a000000-0000-0000-0000-000000000001', '0a100000-0000-0000-0000-000000000001', 'x', -1.00, 'expense', current_date - 1, 'expected', '0a500000-0000-0000-0000-000000000001', 'out::x', current_date - 1)$q$)
    = 'transactions_origin_occurrence' AS c_expected_naming_two_is_refused_correct,
  public.zz_origin_spec_try($q$INSERT INTO public.transactions (user_id, account_id, description, amount, type, date, origin, origin_occurrence_date)
    VALUES ('0a000000-0000-0000-0000-000000000001', '0a100000-0000-0000-0000-000000000001', 'x', -1.00, 'expense', current_date - 1, 'typed', current_date - 1)$q$)
    = 'transactions_origin_occurrence' AS c_typed_naming_an_occurrence_is_refused_correct,
  public.zz_origin_spec_try($q$INSERT INTO public.transactions (user_id, account_id, description, amount, type, date, origin)
    VALUES ('0a000000-0000-0000-0000-000000000001', '0a100000-0000-0000-0000-000000000001', 'Typed by hand', -1.00, 'expense', current_date - 1, 'typed')$q$)
    = 'ok' AS c_a_plain_typed_origin_is_accepted_correct;

-- ── (d) The older row is as it was ──────────────────────────────────────────
SELECT
  (SELECT origin IS NULL AND origin_occurrence_date IS NULL AND description = 'An older row' AND amount = -10.00
     FROM public.transactions WHERE id = '0a400000-0000-0000-0000-000000000001')
    AS d_an_older_row_is_untouched_correct;

-- ── (e) A restore carries it ────────────────────────────────────────────────
SELECT
  public.zz_origin_spec_try(format($q$SELECT public.restore_user_chunk('transactions', jsonb_build_array(jsonb_build_object(
      'id', '0a400000-0000-0000-0000-000000000031',
      'account_id', '0a100000-0000-0000-0000-000000000001',
      'description', 'Restored entry',
      'amount', -5.00,
      'type', 'expense',
      'date', %L,
      'origin', 'expected',
      'origin_expected_item_id', '0a500000-0000-0000-0000-000000000002',
      'origin_occurrence_date', %L)))$q$,
    public.ledger_today() - 4, public.ledger_today() - 5)) = 'ok'
    AS e_a_restore_chunk_with_an_origin_is_accepted_correct;
SELECT
  (SELECT row(origin, origin_expected_item_id::text, origin_occurrence_date = public.ledger_today() - 5)::text
     FROM public.transactions WHERE id = '0a400000-0000-0000-0000-000000000031')
    = '(expected,0a500000-0000-0000-0000-000000000002,t)' AS e_the_restored_row_remembers_it_correct;

RESET ROLE;
SELECT set_config('request.jwt.claims', '', false) IS NOT NULL AS claim_cleared_again;
DELETE FROM public.transactions        WHERE user_id = :U_ORIGIN;
DELETE FROM public.accounts            WHERE user_id = :U_ORIGIN;
DELETE FROM public.users               WHERE id = :U_ORIGIN;
-- Last, because the deletes above are audited too (20260902120000).
DELETE FROM public.financial_audit_log WHERE user_id = :U_ORIGIN;
DROP FUNCTION public.zz_origin_spec_try(text);
REVOKE ALL ON public.accounts, public.transactions FROM authenticated;
REVOKE USAGE ON SCHEMA public FROM authenticated;
