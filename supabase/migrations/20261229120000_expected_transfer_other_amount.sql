-- An expected transfer between accounts in different currencies.
--
-- One figure cannot be both sides, so until now such a transfer could not be
-- saved as expected. Two nullable columns, both pennies in the OTHER account's
-- currency, both positive magnitudes like the figure beside them:
--
--   expected_items.counterpart_amount_minor
--     About what the other account's side comes to. NULL means the other side
--     is the same figure, which is every item made before this migration and
--     every transfer inside one currency.
--
--   expected_item_says.counterpart_amount_minor
--     The other side of ONE changed occurrence. amount_minor is the side in
--     the say's own account_id. Only for an amount say about a hand-made item:
--     a recurring pattern's two sides are two patterns, spoken about apart.
--
-- SAFE BEFORE THE CODE AND AFTER IT. No row is rewritten. The app reads whole
-- rows, and names either column only when it has a figure for it, so nothing
-- but a transfer between currencies needs this applied.
--
-- Row security, grants, the plan guard and restore_user_chunk are untouched:
-- the restore reads each row whole, new columns included.
--
-- Proof: scripts/local-db/expected-items.test.sql, as the `authenticated` role.

ALTER TABLE public.expected_items
  ADD COLUMN IF NOT EXISTS counterpart_amount_minor bigint;

ALTER TABLE public.expected_items
  DROP CONSTRAINT IF EXISTS expected_items_counterpart_amount;

ALTER TABLE public.expected_items
  ADD CONSTRAINT expected_items_counterpart_amount
  CHECK (counterpart_amount_minor IS NULL OR (
    counterpart_account_id IS NOT NULL
    AND counterpart_amount_minor > 0 AND counterpart_amount_minor <= 100000000000));

COMMENT ON COLUMN public.expected_items.counterpart_amount_minor IS
  'About what the other account''s side of an expected transfer between currencies comes to, in pennies of that account''s currency. NULL when the two sides are one figure.';

ALTER TABLE public.expected_item_says
  ADD COLUMN IF NOT EXISTS counterpart_amount_minor bigint;

ALTER TABLE public.expected_item_says
  DROP CONSTRAINT IF EXISTS expected_item_says_counterpart_amount;

ALTER TABLE public.expected_item_says
  ADD CONSTRAINT expected_item_says_counterpart_amount
  CHECK (counterpart_amount_minor IS NULL OR (
    say = 'amount' AND expected_item_id IS NOT NULL
    AND counterpart_amount_minor > 0 AND counterpart_amount_minor <= 100000000000));

COMMENT ON COLUMN public.expected_item_says.counterpart_amount_minor IS
  'The other account''s side of one changed occurrence, in pennies of that account''s currency. NULL unless both sides were given.';
