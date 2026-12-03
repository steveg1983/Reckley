-- forecast_warning_marks: which accounts the server has already told a phone
-- are FORECAST to go past their warning line.
--
-- The owner, 3 Dec 2026: the Dashboard's "Needs Your Attention" names the
-- first day in the next thirty that an account's forecast goes past the line
-- set on it (#704). api/_lib/forecast-push.ts asks the same question once an
-- hour, with the same code, and this table is what makes it say so ONCE:
--
--   * a row exists while a crossing is forecast and the push has gone;
--   * it is deleted when the forecast no longer crosses in the next thirty
--     days, when the account goes past the line for real (the low-balance
--     push's business from then on, low_balance_marks), or when the warning
--     is switched off. That re-arms the push for the next prediction.
--
-- crossing_day is the day that was announced, kept for diagnosis only: the
-- job never reads it back, and a crossing whose day moves is not announced
-- again.
--
-- Nobody but the server reads or writes it. RLS on with no policy, and the
-- browser roles hold no grant. Holds no amounts.
--
-- No backup carries it and no restore writes it: it is the server's memory of
-- what it has said, not part of anybody's ledger. Deleting an account or a
-- user takes its rows with it (both foreign keys cascade).

DO $$
BEGIN
  IF to_regclass('public.accounts') IS NULL OR to_regclass('public.users') IS NULL THEN
    RAISE EXCEPTION 'wrong_base_missing_accounts: public.accounts or public.users does not exist.'
      USING ERRCODE = 'P0001',
            HINT = 'Apply the migrations in order with `npm run db:migrate`.';
  END IF;
  IF to_regclass('public.forecast_warning_marks') IS NOT NULL THEN
    RAISE EXCEPTION 'forecast_warning_marks_already_exists: this migration has already been applied and must not run twice.'
      USING ERRCODE = 'P0001',
            HINT = 'If something needs changing, write a new migration for it.';
  END IF;
END
$$;

CREATE TABLE public.forecast_warning_marks (
  account_id    uuid PRIMARY KEY REFERENCES public.accounts(id) ON DELETE CASCADE,
  user_id       uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  crossing_day  date NOT NULL,
  notified_at   timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX forecast_warning_marks_user_idx ON public.forecast_warning_marks (user_id);

COMMENT ON TABLE public.forecast_warning_marks IS
  'One row per account the server has pushed a "forecast to go past your warning line" notification for, kept while a crossing stays forecast and deleted when it no longer is, so each prediction is announced once. Service-role only. Holds no amounts.';

ALTER TABLE public.forecast_warning_marks ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.forecast_warning_marks FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.forecast_warning_marks TO service_role;
