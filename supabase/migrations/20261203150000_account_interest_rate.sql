-- AN ACCOUNT'S INTEREST RATE. ADDITIVE: one nullable column on accounts and one
-- CHECK over it. No existing row is rewritten, and no existing value changes.
--
-- The owner's roadmap, 1 Dec 2026: "Loans: interest rate, payoff projection."
-- The rate is what the person types on a loan or mortgage in Account Settings.
-- The app reads it, with what is owed and the payments expected into the
-- account, to estimate when the loan will be paid off and what the interest
-- will come to (src/utils/loanPayoff). The estimate is never stored.
--
-- ── THE COLUMN ──────────────────────────────────────────────────────────────
-- interest_rate   numeric(7,4), a percentage a year: 4.5 is 4.5%. NULL is "not
--                 said", which is every existing account and the default. Zero
--                 is a real rate (an interest-free loan) and is not NULL.
--                 Bounded 0 to 100: a figure outside that is a typing slip,
--                 and the estimate built on it would be nonsense.
--
-- It is information about the account, not money: no balance, reconcile,
-- budget, report or forecast balance reads it. Nothing posts interest from
-- it; a lender's interest still arrives as the transactions it always has.
--
-- ── WHAT IS UNTOUCHED ───────────────────────────────────────────────────────
-- * Row security: the column is covered by the accounts policies as they are.
-- * The plan guard (20261130120000): an account with no plan is refused the
--   UPDATE that would set a rate, aloud, like every other account edit.
-- * The audit trigger (20260902120000): it records whole rows, so a changed
--   rate is audited with no change to it.
-- * restore_user_chunk: it inserts `jsonb_populate_recordset(NULL::accounts)`
--   whole, so the new column travels with no change to it. A backup made
--   before this column simply has no rate to restore.
--
-- Adding a nullable column with no default writes nothing to existing rows;
-- adding the CHECK reads every row once to validate it and writes nothing.
--
-- The app loads before this is applied: accounts are read with `select *`, and
-- a missing column reads as "not said". Until it is applied, saving a rate in
-- Account Settings is refused by the database; nothing else about the save
-- path changes, because the app sends the rate only when it was changed.
--
-- Apply with `npm run db:migrate` from the worktree (supabase/migrations/README.md).

DO $$
BEGIN
  IF to_regclass('public.accounts') IS NULL THEN
    RAISE EXCEPTION 'wrong_base_missing_accounts: public.accounts does not exist.'
      USING ERRCODE = 'P0001',
            HINT = 'Apply the migrations in order with `npm run db:migrate`.';
  END IF;
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
     WHERE table_schema = 'public' AND table_name = 'accounts' AND column_name = 'interest_rate'
  ) THEN
    RAISE EXCEPTION 'interest_rate_already_exists: this migration has already been applied and must not run twice.'
      USING ERRCODE = 'P0001',
            HINT = 'If something needs changing, write a new migration for it.';
  END IF;
END
$$;

ALTER TABLE public.accounts
  ADD COLUMN interest_rate numeric(7,4);

ALTER TABLE public.accounts
  ADD CONSTRAINT accounts_interest_rate_bounded
  CHECK (interest_rate IS NULL OR (interest_rate >= 0 AND interest_rate <= 100));

COMMENT ON COLUMN public.accounts.interest_rate IS
  'The yearly interest rate the owner typed for this account, as a percentage (4.5 is 4.5%). NULL is not said; zero is a real rate. Read by the app to estimate a loan''s payoff; nothing posts interest from it.';

-- Make PostgREST pick up the new column immediately rather than on its next
-- periodic reload.
NOTIFY pgrst, 'reload schema';
