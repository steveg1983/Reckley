-- NO TRANSACTION DATED AFTER TODAY: THE DATABASE'S BACKSTOP.
--
-- The owner's ruling (1-2 Dec 2026): "Nothing with a forward date can impact
-- today's real balance." A transaction records money that HAS moved, so a
-- real one is never dated after today. The app enforces that at every entry
-- point (src/utils/futureDate.ts, #699). This file is for the writers that do
-- not pass through the app's own rule: the browser writes the ledger straight
-- to this database under row security, so a script holding a sign-in could
-- otherwise store a date the app would never offer.
--
-- WHAT IT REFUSES. A row trigger on public.transactions refuses, aloud, by
-- name (`date_after_today`), an INSERT whose date is after ledger_today() + 1,
-- and an UPDATE that MOVES a date there. An UPDATE that leaves the date as it
-- was is never refused, so a row dated after today before this rule existed
-- can still have its category, amount or note changed. That is the app's rule
-- too (futureDateRefusal's `unchangedFrom`).
--
-- WHY ONE DAY OF TOLERANCE. "Today" here is the calendar day in Europe/London
-- (`ledger_today()`), named through `AT TIME ZONE`, never CURRENT_DATE: the
-- database session runs in UTC, and the UTC day is yesterday from midnight
-- until one in the morning all summer. The app reads the person's own clock,
-- which can run ahead of London: someone abroad east of here, or a device a
-- few minutes fast at midnight. Refusing their honest "today" would be the
-- backstop overruling the rule it backs. So the database refuses only what is
-- after TOMORROW; the app stays strict. A row dated tomorrow can therefore be
-- stored by a writer that bypasses the app, and that is the accepted cost.
--
-- WHO IT DOES NOT APPLY TO. Exactly as refuse_write_without_plan
-- (20261130120000) decides it: `service_role`, and any role that bypasses row
-- security. That is the server: the bank feed (api/banking/sync-transactions,
-- api/cron/bank-feeds), the statement-file imports (api/data/import-transactions,
-- where the importers already leave such rows out) and the Claude connector
-- (api/mcp, which refuses the date itself). A feed row a bank dates a day or
-- two ahead is not refused here; the feed answers for its own dates.
--
-- TWO BROWSER WRITERS THAT ARE NOT THE SERVER, and so ARE held to it:
--   * restore from a backup (restore_user_chunk, called with the signed-in
--     client from src/services/backupService.ts), and
--   * the Microsoft Money import (direct table inserts through the signed-in
--     client, src/services/import/msMoney/msMoneyImport.ts).
-- Either is refused, aloud, for a row dated after tomorrow. Nothing is
-- half-written by the refusal: each statement is refused whole. The Money
-- import leaves every row dated after today out of its plan before it writes
-- (src/services/import/msMoney/transform.ts), so it does not reach this guard.
-- A restore writes what the backup holds; the pre-flight count below says
-- whether any ledger holds such a row today, which is what a backup taken from
-- it would carry.
--
-- NO PIN. ledger_today() reads the clock and nothing else. A setting a test
-- harness could set would be a setting a signed-in session could set too,
-- and the guard would have a switch beside it. The proof
-- (scripts/local-db/future-date.test.sql) states its dates relative to
-- ledger_today() instead, so it needs none.
--
-- NOTHING IS REWRITTEN OR DELETED. Existing rows keep their dates.
--
-- PRE-FLIGHT, to run (read-only) BEFORE applying, in the SQL editor. It
-- counts and names nothing:
--
--   SELECT count(*)                AS transactions_after_tomorrow,
--          count(DISTINCT user_id) AS accounts_holding_one
--     FROM public.transactions
--    WHERE date > (now() AT TIME ZONE 'Europe/London')::date + 1;
--
-- Apply with `npm run db:migrate` from the worktree (supabase/migrations/README.md).

DO $$
BEGIN
  IF to_regclass('public.transactions') IS NULL THEN
    RAISE EXCEPTION 'wrong_base_missing_transactions: public.transactions does not exist.'
      USING ERRCODE = 'P0001',
            HINT = 'Apply the migrations in order with `npm run db:migrate`.';
  END IF;
END
$$;

CREATE OR REPLACE FUNCTION public.ledger_today()
RETURNS date
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
  SELECT (pg_catalog.now() AT TIME ZONE 'Europe/London')::date;
$$;

COMMENT ON FUNCTION public.ledger_today() IS
  'Today as a calendar day in Europe/London, the day the ledger''s "after today" rule is measured against. The database''s copy of src/utils/futureDate.ts isoDayIn(SERVER_TIME_ZONE).';

REVOKE ALL ON FUNCTION public.ledger_today() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.ledger_today() TO anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.refuse_transaction_dated_after_today()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  -- The server, and anything row security does not apply to. The same test
  -- refuse_write_without_plan makes, so the two guards agree on who is exempt.
  IF current_user = 'service_role'
     OR EXISTS (
       SELECT 1 FROM pg_catalog.pg_roles r
       WHERE r.rolname = current_user AND (r.rolsuper OR r.rolbypassrls)
     ) THEN
    RETURN NEW;
  END IF;

  -- A date the row already carries stands, whatever it is.
  IF TG_OP = 'UPDATE' AND NEW.date IS NOT DISTINCT FROM OLD.date THEN
    RETURN NEW;
  END IF;

  IF NEW.date > public.ledger_today() + 1 THEN
    RAISE EXCEPTION 'date_after_today: that date is after today, and a transaction records money that has moved. Nothing was saved.'
      USING ERRCODE = 'P0001',
            DETAIL = pg_catalog.format('Dated %s; today in the UK is %s.', NEW.date, public.ledger_today()),
            HINT = 'Choose today or an earlier day.';
  END IF;

  RETURN NEW;
END;
$$;

COMMENT ON FUNCTION public.refuse_transaction_dated_after_today() IS
  'Row trigger on transactions: refuses, aloud (date_after_today), a date after ledger_today() + 1 on INSERT, or a date MOVED there on UPDATE. Stands aside for the service role. See 20261202120000.';

DROP TRIGGER IF EXISTS transactions_not_dated_after_today ON public.transactions;
CREATE TRIGGER transactions_not_dated_after_today
  BEFORE INSERT OR UPDATE OF date ON public.transactions
  FOR EACH ROW EXECUTE FUNCTION public.refuse_transaction_dated_after_today();
