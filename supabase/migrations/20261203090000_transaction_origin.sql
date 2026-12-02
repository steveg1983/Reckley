-- WHERE A TRANSACTION CAME FROM. ADDITIVE: four nullable columns on
-- transactions, two CHECKs over them, and the one write RPC that may set them.
-- No existing row is rewritten, and no existing value changes.
--
-- Owner's rulings, 2 Dec 2026: "A prediction is never a transaction", and a
-- row made from a prediction "remembers it and gets a wider match (a few
-- days), asking when in doubt, never silently."
--
-- ── THE COLUMNS ─────────────────────────────────────────────────────────────
-- origin                   'typed' | 'imported' | 'fed' | 'expected', or NULL.
--                          NULL is "unknown": every row written before this
--                          column, and every writer that does not say. Nothing
--                          here, or anywhere, backfills or guesses it.
-- origin_expected_item_id  For 'expected': the hand-made item the row was
-- origin_pattern_subject   entered from, OR the confirmed pattern's subject
--                          (its key without the account prefix; the account
--                          is the row's own). Exactly one of the two.
-- origin_occurrence_date   For 'expected': the occurrence's date.
--
-- "Enter it now" (the app, utils/expectedEntry) writes 'expected'. The app's
-- selector (utils/expectedItems) counts the remembered occurrence as met by
-- the row whatever its date or amount; the bank feed and the statement
-- importers give such a row a five-day match instead of one, and ask when in
-- doubt. Origin is information about the row, not money: no balance, reconcile,
-- budget or report reads it.
--
-- origin_expected_item_id is a plain uuid with NO foreign key, on purpose: a
-- restore sends transactions before expected_items, and no constraint in this
-- schema is DEFERRABLE. The backup remaps it as it remaps every plain uuid
-- column (services/backup/format.ts). An item deleted later leaves the id
-- naming nothing, which the app reads as nothing.
--
-- ── WHAT IS UNTOUCHED ───────────────────────────────────────────────────────
-- * The date guard (20261202120000) and the plan guard (20261130120000).
-- * update_transaction_atomic: its column list does not carry origin, so the
--   app's edit path leaves where a row came from as it was.
-- * The importers' and the feed's RPCs: they do not set origin in this change.
-- * restore_user_chunk: it inserts `jsonb_populate_recordset(NULL::transactions)`
--   whole, so the new columns travel with no change to it.
--
-- ── create_transaction_atomic ───────────────────────────────────────────────
-- Copied exactly from 20260808150000_create_honours_is_cleared.sql (the newest
-- that defines it) with the four columns added at the end of its column list.
-- Guarded: refused if the live function is not that one.
--
-- Adding a nullable column with no default writes nothing to existing rows;
-- adding the CHECKs reads every row once to validate it and writes nothing.
--
-- Apply with `npm run db:migrate` from the worktree (supabase/migrations/README.md).
-- Proof: scripts/local-db/transaction-origin.test.sql, run as `authenticated`.

DO $$
DECLARE
  v_def text;
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
     WHERE table_schema = 'public' AND table_name = 'transactions'
       AND column_name IN ('origin', 'origin_expected_item_id', 'origin_pattern_subject', 'origin_occurrence_date')
  ) THEN
    RAISE EXCEPTION 'transaction_origin_already_exists: this migration has already been applied and must not run twice.'
      USING ERRCODE = 'P0001',
            HINT = 'If something needs changing, write a new migration for it.';
  END IF;
  IF to_regclass('public.expected_items') IS NULL THEN
    RAISE EXCEPTION 'wrong_base_missing_expected_items: 20261202180000 has not been applied.'
      USING ERRCODE = 'P0001',
            HINT = 'Apply the migrations in order with `npm run db:migrate`.';
  END IF;
  IF to_regprocedure('public.create_transaction_atomic(jsonb)') IS NULL THEN
    RAISE EXCEPTION 'wrong_base_create_transaction_atomic: the function does not exist.'
      USING ERRCODE = 'P0001',
            HINT = 'Apply the migrations in order with `npm run db:migrate`.';
  END IF;
  v_def := pg_catalog.pg_get_functiondef(to_regprocedure('public.create_transaction_atomic(jsonb)'));
  IF pg_catalog.strpos(v_def, 'category_confirmed') = 0
     OR pg_catalog.strpos(v_def, '''is_cleared''') = 0
     OR pg_catalog.strpos(v_def, 'statement_sequence') = 0
     OR pg_catalog.strpos(v_def, 'write_financial_audit') = 0
     OR pg_catalog.strpos(v_def, 'origin') > 0 THEN
    RAISE EXCEPTION 'wrong_base_create_transaction_atomic: the live create_transaction_atomic is not the one 20260808150000 defines.'
      USING ERRCODE = 'P0001',
            HINT = 'Read the live definition before copying over it.';
  END IF;
END
$$;

-- ── The columns ─────────────────────────────────────────────────────────────

ALTER TABLE public.transactions
  ADD COLUMN origin                  text,
  ADD COLUMN origin_expected_item_id uuid,
  ADD COLUMN origin_pattern_subject  text,
  ADD COLUMN origin_occurrence_date  date;

ALTER TABLE public.transactions
  ADD CONSTRAINT transactions_origin_known CHECK (
    origin IS NULL OR origin IN ('typed', 'imported', 'fed', 'expected')
  ),
  -- 'expected' names exactly one occurrence; every other origin names none.
  ADD CONSTRAINT transactions_origin_occurrence CHECK (
    CASE
      WHEN origin = 'expected' THEN
        origin_occurrence_date IS NOT NULL
        AND (origin_expected_item_id IS NULL) <> (origin_pattern_subject IS NULL)
        AND (origin_pattern_subject IS NULL OR length(origin_pattern_subject) BETWEEN 1 AND 1000)
      ELSE
        origin_expected_item_id IS NULL
        AND origin_pattern_subject IS NULL
        AND origin_occurrence_date IS NULL
    END
  );

COMMENT ON COLUMN public.transactions.origin IS
  'Where the row came from: typed, imported, fed, or expected (entered from an expected occurrence with "Enter it now"). NULL is unknown: never backfilled or guessed. Information, never money: no balance, reconcile, budget or report reads it. Added by 20261203090000.';
COMMENT ON COLUMN public.transactions.origin_expected_item_id IS
  'For origin = expected: the hand-made expected item the row was entered from. A plain uuid, no foreign key (a restore sends transactions before expected_items); the backup remaps it. Added by 20261203090000.';
COMMENT ON COLUMN public.transactions.origin_pattern_subject IS
  'For origin = expected: the confirmed pattern''s key without its account prefix (the account is the row''s own). Added by 20261203090000.';
COMMENT ON COLUMN public.transactions.origin_occurrence_date IS
  'For origin = expected: the date of the occurrence the row was entered from. Added by 20261203090000.';

-- ── The write RPC ───────────────────────────────────────────────────────────
-- Copied exactly from 20260808150000_create_honours_is_cleared.sql; the four
-- origin columns are the only change, at the end of both lists.

CREATE OR REPLACE FUNCTION public.create_transaction_atomic(p jsonb)
RETURNS public.transactions
LANGUAGE plpgsql SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_tx public.transactions;
BEGIN
  INSERT INTO public.transactions (
    id, user_id, account_id, description, amount, type, date,
    category, notes, tags, is_recurring, is_cleared, transfer_account_id,
    metadata, category_id, merchant_name, location_city,
    location_country, payment_channel, statement_sequence, category_confirmed,
    origin, origin_expected_item_id, origin_pattern_subject, origin_occurrence_date
  ) VALUES (
    COALESCE(NULLIF(p->>'id', '')::uuid, gen_random_uuid()),
    (p->>'user_id')::uuid,
    (p->>'account_id')::uuid,
    p->>'description',
    (p->>'amount')::numeric,
    p->>'type',
    (p->>'date')::date,
    p->>'category',
    p->>'notes',
    CASE WHEN p ? 'tags' AND jsonb_typeof(p->'tags') = 'array'
         THEN ARRAY(SELECT jsonb_array_elements_text(p->'tags'))
         ELSE NULL END,
    COALESCE((p->>'is_recurring')::boolean, false),
    COALESCE((p->>'is_cleared')::boolean, false),
    NULLIF(p->>'transfer_account_id', '')::uuid,
    COALESCE(p->'metadata', '{}'::jsonb),
    NULLIF(p->>'category_id', '')::uuid,
    p->>'merchant_name',
    p->>'location_city',
    p->>'location_country',
    p->>'payment_channel',
    NULLIF(p->>'statement_sequence', '')::integer,
    COALESCE((p->>'category_confirmed')::boolean, true),
    NULLIF(p->>'origin', ''),
    NULLIF(p->>'origin_expected_item_id', '')::uuid,
    NULLIF(p->>'origin_pattern_subject', ''),
    NULLIF(p->>'origin_occurrence_date', '')::date
  )
  RETURNING * INTO v_tx;

  UPDATE public.accounts
     SET balance = balance + v_tx.amount,
         updated_at = now()
   WHERE id = v_tx.account_id
     AND user_id = v_tx.user_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'account_not_found_or_not_owned'
      USING ERRCODE = 'P0001',
            HINT = 'The account does not exist or does not belong to this user.';
  END IF;

  PERFORM public.write_financial_audit(
    v_tx.user_id, 'transaction', v_tx.id, 'create', NULL, to_jsonb(v_tx)
  );

  RETURN v_tx;
END;
$$;
COMMENT ON FUNCTION public.create_transaction_atomic(jsonb) IS
  'Create ONE transaction, move its account''s balance and write its audit entry, in one database transaction: all of it commits or none of it does. Carries every column a caller may state, including is_cleared and, since 20261203090000, where the row came from (origin and the occurrence an expected entry remembers). Refuses account_not_found_or_not_owned when the named account does not belong to the named user.';
