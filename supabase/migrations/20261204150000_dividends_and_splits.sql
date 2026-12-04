-- Two more kinds of investment event: a dividend taken as new shares, and a
-- share split.
--
-- The owner's rulings (1 Dec 2026): a dividend is offered as cash or as new
-- shares each time; a reinvested dividend is "a purchase from dividend,
-- distinct from a purchase from cash", and "still records income equal to
-- the cost of the new shares, cash balance untouched"; share splits, as
-- Microsoft Money offers them.
--
-- ── WHAT CHANGES ────────────────────────────────────────────────────────────
--
-- `investment_events.kind` admitted three words (20260827200000): buy, sell,
-- write_off. Its header said a later migration "may extend the CHECK when
-- live trading needs one". This is that migration. Two words are added:
--
--   * `reinvest`: units arrive and their cost joins the pool, exactly as a
--     buy's do. What differs is outside this table: no cash leaves anywhere,
--     and the register row that carries the cost is dividend income of the
--     same amount. A dividend paid as CASH is still not an event at all (the
--     26 Aug ruling stands: what does not change the quantity is cash).
--   * `split`: `quantity` new units for every `split_from` held. The units
--     multiply by quantity / split_from; what they cost does not move; no
--     money moves. A consolidation is the same row with the smaller number
--     first. Two numbers and not one ratio, because 1 for 3 is not a decimal.
--
-- One nullable column, `split_from`. A split says it and nothing else may; a
-- split also carries no price and no amount, so a row cannot describe a
-- split that moved money.
--
-- ── SAFE BEFORE THE CODE AND AFTER IT ───────────────────────────────────────
--
-- No row is rewritten: every existing row is a buy, a sale or a write-off
-- with no split_from, which the new checks admit. The app reads the events
-- with `split_from` and asks again without it on 42703, so the registers and
-- net worth work on either side of this migration. Recording a reinvested
-- dividend or a split before it is applied is refused by the old CHECK, and
-- the app writes the event before any money row, so a refusal leaves nothing.
--
-- Row security, grants and the plan guard are the table's own and untouched.
--
-- Proof: scripts/local-db/investment-events.test.sql, as the `authenticated`
-- role.

-- The kind CHECK was declared inline, so its name is Postgres's choice. It is
-- found by what it says rather than assumed.
DO $$
DECLARE
  found record;
BEGIN
  FOR found IN
    SELECT conname
      FROM pg_constraint
     WHERE conrelid = 'public.investment_events'::regclass
       AND contype = 'c'
       AND pg_get_constraintdef(oid) LIKE '%write_off%'
  LOOP
    EXECUTE format('ALTER TABLE public.investment_events DROP CONSTRAINT %I', found.conname);
  END LOOP;
END
$$;

ALTER TABLE public.investment_events
  ADD CONSTRAINT investment_events_kind_check
  CHECK (kind IN ('buy', 'reinvest', 'sell', 'write_off', 'split'));

ALTER TABLE public.investment_events
  ADD COLUMN IF NOT EXISTS split_from numeric(20,8);

COMMENT ON COLUMN public.investment_events.split_from IS
  'A split only: `quantity` new units for every `split_from` held. NULL for every other kind.';

ALTER TABLE public.investment_events
  DROP CONSTRAINT IF EXISTS investment_events_split_shape;

ALTER TABLE public.investment_events
  ADD CONSTRAINT investment_events_split_shape
  CHECK (
    (kind = 'split' AND split_from IS NOT NULL AND split_from > 0 AND amount = 0 AND price IS NULL)
    OR (kind <> 'split' AND split_from IS NULL)
  );
