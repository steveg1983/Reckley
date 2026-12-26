-- The rate a trade in a foreign-priced security was struck at.
--
-- investment_events are kept in the ACCOUNT's money. A holding row keeps its
-- average cost in the SECURITY's own currency. With one trade the two sit
-- side by side; once a second trade is pooled with it, nothing says what
-- either cost in the security's currency, so deleting one of them could not
-- put the average cost back. The rate is what joins the two figures, and it
-- is a fact about the trade.
--
-- One nullable column: account money for one unit of the security's own
-- currency. NULL when the two are the same, and on every trade recorded
-- before this migration. A split moves no money, so it has none.
--
-- SAFE BEFORE THE CODE AND AFTER IT. No row is rewritten. The app asks for
-- the column and asks again without it on 42703, and a trade recorded before
-- the column exists is saved without its rate.
--
-- Row security, grants and the plan guard are the table's own and untouched.
--
-- Proof: scripts/local-db/investment-events.test.sql, as the `authenticated`
-- role.

ALTER TABLE public.investment_events
  ADD COLUMN IF NOT EXISTS fx_rate numeric(20,10);

COMMENT ON COLUMN public.investment_events.fx_rate IS
  'Account money for one unit of the security''s own currency, when they differ. NULL otherwise, and on trades recorded before 26 Dec 2026.';

ALTER TABLE public.investment_events
  DROP CONSTRAINT IF EXISTS investment_events_fx_rate_shape;

ALTER TABLE public.investment_events
  ADD CONSTRAINT investment_events_fx_rate_shape
  CHECK (fx_rate IS NULL OR (fx_rate > 0 AND kind <> 'split'));
