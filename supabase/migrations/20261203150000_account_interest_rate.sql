-- AN ACCOUNT'S INTEREST RATE, HOW IT IS CHARGED, AND A LOAN'S TERMS. ADDITIVE:
-- five nullable columns on accounts and a CHECK over each. No existing row is
-- rewritten, and no existing value changes.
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
-- interest_method text, how the lender charges interest (owner, 3 Dec 2026):
--                 'reducing' = daily interest on what is owed, added as it goes
--                 (most mortgages and bank loans); 'added' = the interest for
--                 the whole term added at the start and repaid in equal
--                 payments (most UK car finance). NULL is "not said"; the app
--                 reads a rate with no method as 'reducing'.
-- loan_amount_borrowed  numeric(20,2) > 0, what was borrowed.
-- loan_monthly_payment  numeric(20,2) > 0, the equal monthly payment.
-- loan_term_months      integer 1 to 600, how many monthly payments.
--                 The total to repay is monthly x months, derived and never
--                 stored; so are the interest, the flat rate and the APR
--                 (src/utils/fixedSumLoan).
--
-- All five are information about the account, not money: no balance, reconcile,
-- budget, report or forecast balance reads it. Nothing posts interest from
-- it; a lender's interest still arrives as the transactions it always has.
--
-- ── WHAT IS UNTOUCHED ───────────────────────────────────────────────────────
-- * Row security: the column is covered by the accounts policies as they are.
-- * The plan guard (20261130120000): an account with no plan is refused the
--   UPDATE that would set a rate, aloud, like every other account edit.
-- * The audit trigger (20260902120000): it records whole rows, so a changed
--   rate or term is audited with no change to it.
-- * restore_user_chunk: it inserts `jsonb_populate_recordset(NULL::accounts)`
--   whole, so the new columns travel with no change to it. A backup made
--   before them simply has no rate or terms to restore.
--
-- Adding a nullable column with no default writes nothing to existing rows;
-- adding a CHECK reads every row once to validate it and writes nothing.
--
-- The app loads before this is applied: accounts are read with `select *`, and
-- a missing column reads as "not said". Until it is applied, saving a rate in
-- Account Settings is refused by the database; nothing else about the save
-- path changes, because the app sends each of these only when it was changed.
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
  ADD COLUMN interest_rate numeric(7,4),
  ADD COLUMN interest_method text,
  ADD COLUMN loan_amount_borrowed numeric(20,2),
  ADD COLUMN loan_monthly_payment numeric(20,2),
  ADD COLUMN loan_term_months integer;

ALTER TABLE public.accounts
  ADD CONSTRAINT accounts_interest_rate_bounded
  CHECK (interest_rate IS NULL OR (interest_rate >= 0 AND interest_rate <= 100));

ALTER TABLE public.accounts
  ADD CONSTRAINT accounts_interest_method_known
  CHECK (interest_method IS NULL OR interest_method IN ('reducing', 'added'));

ALTER TABLE public.accounts
  ADD CONSTRAINT accounts_loan_amount_borrowed_positive
  CHECK (loan_amount_borrowed IS NULL OR loan_amount_borrowed > 0);

ALTER TABLE public.accounts
  ADD CONSTRAINT accounts_loan_monthly_payment_positive
  CHECK (loan_monthly_payment IS NULL OR loan_monthly_payment > 0);

ALTER TABLE public.accounts
  ADD CONSTRAINT accounts_loan_term_months_bounded
  CHECK (loan_term_months IS NULL OR (loan_term_months >= 1 AND loan_term_months <= 600));

COMMENT ON COLUMN public.accounts.interest_rate IS
  'The yearly interest rate the owner typed for this account, as a percentage (4.5 is 4.5%). NULL is not said; zero is a real rate. Read by the app to estimate a loan''s payoff; nothing posts interest from it.';

COMMENT ON COLUMN public.accounts.interest_method IS
  'How the lender charges interest: reducing (daily, added as it goes) or added (the whole term''s interest added at the start). NULL is not said; a rate with no method is read as reducing.';
COMMENT ON COLUMN public.accounts.loan_amount_borrowed IS
  'What was borrowed, as the owner typed it. Information, never money: nothing posts from it and no balance reads it.';
COMMENT ON COLUMN public.accounts.loan_monthly_payment IS
  'The equal monthly payment, as the owner typed it. Information, never money.';
COMMENT ON COLUMN public.accounts.loan_term_months IS
  'How many monthly payments, 1 to 600. The total to repay (payment x months) is derived, never stored.';

-- Make PostgREST pick up the new column immediately rather than on its next
-- periodic reload.
NOTIFY pgrst, 'reload schema';
