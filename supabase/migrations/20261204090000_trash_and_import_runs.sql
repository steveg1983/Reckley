-- UNDO: A TRASH FOR DELETED TRANSACTIONS, AND A RECORD OF EACH FILE IMPORT.
-- ADDITIVE: two new tables, one nullable column on transactions, one nullable
-- column on attachments, and functions. No existing row is rewritten.
--
-- Owner's rulings, 3 Dec 2026:
--   * A transaction deleted by hand goes to a Trash for thirty days, with its
--     splits and its attached files, and can be put back exactly as it was.
--     "Delete all my data" stays permanent.
--   * Each statement-file import (CSV, OFX, QIF) made from now on is recorded
--     as one entry, and can be undone: the rows a person chooses are removed
--     into the Trash, so the undo can itself be undone.
--
-- ── THE TRASH IS A TABLE, NOT A FLAG ────────────────────────────────────────
-- A deleted row LEAVES `transactions`. A "deleted" flag would have to be
-- excluded by every sum in the app and the database (the stored balance, the
-- derived balances, every report, the feed's and the importers' duplicate
-- rules, three unique indexes), and one sum that forgot would count money
-- that is not there. So `delete_transaction_atomic` copies the whole row and
-- its splits into `deleted_transactions` and then deletes it as it always
-- has: the balance moves, the audit row is written, the feed's tombstone is
-- left. Nothing that reads `transactions` changes.
--
-- ── WHAT GOES TO THE TRASH, AND WHAT DOES NOT ───────────────────────────────
-- Only a delete through `delete_transaction_atomic`, which is every delete a
-- person makes by hand (one row, a bulk delete, the duplicate sweep, an
-- undone import). NOT: `wipe_user_financial_data` and the chunked wipe (the
-- accounts go, and the trash goes with them by cascade), a deleted account,
-- an erased login, and `delete_transaction_for_good`, which is for the app
-- taking back a row it wrote a moment ago and could not finish.
--
-- ── PUTTING ONE BACK ────────────────────────────────────────────────────────
-- `restore_deleted_transaction` re-inserts the row under its own id with
-- every column it had (tick, reconciled state, review flags, import and feed
-- ids), re-inserts its splits, moves the balance back, lifts the feed's
-- tombstone so the bank does not think it is still deleted, and re-links a
-- transfer when the other side is still there and still unlinked, giving
-- that side back the transfer fields it had. When BOTH sides were deleted,
-- each comes back as it was deleted, and the pair is whole again once the
-- second is back, whichever order they return in. It is refused, by name,
-- when the same row has come in again meanwhile (`restore_would_duplicate`).
--
-- ── ATTACHED FILES WAIT IN THE TRASH TOO ────────────────────────────────────
-- An attachment row moves from its transaction to the trash entry
-- (`attachments.trashed_transaction_id`) and back on a restore. It still
-- counts toward the account's 1 GB while it waits. When the entry is emptied
-- or expires, the attachment rows cascade away and their files are queued
-- for the server to remove, as any deleted attachment's is.
-- A browser has no UPDATE on `attachments`, so the two moves are made by
-- SECURITY DEFINER triggers, each of which acts only inside the function
-- that sets its transaction-local flag. No session can set those flags
-- itself: PostgREST exposes `public` only, and no public function sets a
-- caller-named setting.
--
-- ── THIRTY DAYS ─────────────────────────────────────────────────────────────
-- `purge_expired_trash()` deletes entries older than thirty days. The server
-- calls it daily (api/cron/trash). A person can also empty an entry, or the
-- whole Trash, themselves: that is a DELETE on their own rows.
--
-- ── AN IMPORT, AS ONE THING ─────────────────────────────────────────────────
-- `import_runs` is one row per file per account. The importer makes the row
-- first and names it on every row it sends (`import_run_id`);
-- `import_transactions_atomic` is restated with that one column added.
-- `undo_import_run` removes the chosen rows of one import into the Trash in
-- a single transaction and marks the import undone. Imports made before this
-- migration name no import and cannot be listed: they were never recorded as
-- one thing.
--
-- ── WHAT GOES WITH WHAT ─────────────────────────────────────────────────────
-- * An account deleted, or the ledger erased: its trash and its imports go.
-- * An import's row deleted from `import_runs`: the transactions stay, and
--   simply name no import.
-- * A person deleted: user_id cascades.
-- Neither table is in a backup file: a restore brings back a ledger, not the
-- history of what was once deleted from it.
-- A backup does carry each transaction's `import_run_id` (it reads whole
-- rows), so `restore_user_chunk` is restated to drop it: restored rows name
-- no import.
--
-- Apply with `npm run db:migrate` from the worktree (supabase/migrations/README.md).

DO $$
DECLARE
  v_src text;
BEGIN
  IF to_regprocedure('public.requesting_user_id()') IS NULL THEN
    RAISE EXCEPTION 'wrong_base_missing_requesting_user_id: owner-only policies cannot be expressed on this database.'
      USING ERRCODE = 'P0001', HINT = 'Apply the migrations in order with `npm run db:migrate`.';
  END IF;
  IF to_regclass('public.attachments') IS NULL THEN
    RAISE EXCEPTION 'wrong_base_missing_attachments: 20261203180000 has not been applied.'
      USING ERRCODE = 'P0001', HINT = 'Apply the migrations in order with `npm run db:migrate`.';
  END IF;
  IF to_regclass('public.deleted_feed_transactions') IS NULL THEN
    RAISE EXCEPTION 'wrong_base_missing_tombstones: 20260828140000 has not been applied.'
      USING ERRCODE = 'P0001', HINT = 'Apply the migrations in order with `npm run db:migrate`.';
  END IF;
  IF to_regclass('public.deleted_transactions') IS NOT NULL OR to_regclass('public.import_runs') IS NOT NULL THEN
    RAISE EXCEPTION 'trash_already_exists: this migration has already been applied and must not run twice.'
      USING ERRCODE = 'P0001', HINT = 'If something needs changing, write a new migration for it.';
  END IF;
  -- The two functions restated below are copied from the files that last
  -- defined them. Refuse if the live ones are not those.
  IF to_regprocedure('public.delete_transaction_atomic(uuid, uuid)') IS NULL
     OR to_regprocedure('public.import_transactions_atomic(uuid, uuid, jsonb)') IS NULL THEN
    RAISE EXCEPTION 'wrong_base_missing_atomic_functions: the delete or the import function is not present.'
      USING ERRCODE = 'P0001';
  END IF;
  v_src := pg_catalog.pg_get_functiondef(to_regprocedure('public.import_transactions_atomic(uuid, uuid, jsonb)'));
  IF pg_catalog.strpos(v_src, 'ON CONFLICT (user_id, import_source, import_source_id) DO NOTHING') = 0
     OR pg_catalog.strpos(v_src, 'needs_review: a file''s rows are new until somebody saves one') = 0
     OR pg_catalog.strpos(v_src, 'import_run_id') > 0 THEN
    RAISE EXCEPTION 'wrong_base_import_transactions_atomic: the live importer is not the one 20260810090000 defines.'
      USING ERRCODE = 'P0001';
  END IF;
  IF to_regprocedure('public.restore_user_chunk(text, jsonb, uuid)') IS NULL THEN
    RAISE EXCEPTION 'wrong_base_restore_user_chunk: the restore function is not present.' USING ERRCODE = 'P0001';
  END IF;
  v_src := pg_catalog.pg_get_functiondef(to_regprocedure('public.restore_user_chunk(text, jsonb, uuid)'));
  IF pg_catalog.strpos(v_src, 'expected_item_says') = 0 OR pg_catalog.strpos(v_src, 'import_run_id') > 0 THEN
    RAISE EXCEPTION 'wrong_base_restore_user_chunk: the live restore_user_chunk is not the one 20261202180000 defines.'
      USING ERRCODE = 'P0001', HINT = 'Apply 20261202180000 first, with `npm run db:migrate`.';
  END IF;
  v_src := pg_catalog.pg_get_functiondef(to_regprocedure('public.delete_transaction_atomic(uuid, uuid)'));
  IF pg_catalog.strpos(v_src, 'balance = balance - v_old.amount') = 0
     OR pg_catalog.strpos(v_src, 'deleted_transactions') > 0 THEN
    RAISE EXCEPTION 'wrong_base_delete_transaction_atomic: the live delete is not the one 20260610150000 defines.'
      USING ERRCODE = 'P0001';
  END IF;
END
$$;

-- ── One file, one account, one import ───────────────────────────────────────

CREATE TABLE public.import_runs (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id    uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  account_id uuid NOT NULL,
  kind       text NOT NULL CHECK (kind IN ('csv', 'ofx', 'qif')),
  file_name  text CHECK (file_name IS NULL OR char_length(btrim(file_name)) BETWEEN 1 AND 255),
  created_at timestamptz NOT NULL DEFAULT now(),
  -- Set by undo_import_run. An undone import takes no more rows.
  undone_at  timestamptz,
  CONSTRAINT import_runs_account_id_user_fkey FOREIGN KEY (account_id, user_id)
    REFERENCES public.accounts (id, user_id) ON DELETE CASCADE,
  -- The anchor the transactions' composite key needs.
  CONSTRAINT import_runs_id_user_unique UNIQUE (id, user_id)
);

CREATE INDEX idx_import_runs_user ON public.import_runs (user_id, created_at DESC);

COMMENT ON TABLE public.import_runs IS
  'One statement-file import into one account (owner, 3 Dec 2026), so it can be listed and undone as one thing. Its rows name it in transactions.import_run_id. Created by 20261204090000.';

ALTER TABLE public.transactions
  ADD COLUMN import_run_id uuid,
  ADD CONSTRAINT transactions_import_run_id_user_fkey FOREIGN KEY (import_run_id, user_id)
    REFERENCES public.import_runs (id, user_id) ON DELETE SET NULL (import_run_id);

CREATE INDEX idx_transactions_import_run ON public.transactions (import_run_id)
  WHERE import_run_id IS NOT NULL;

COMMENT ON COLUMN public.transactions.import_run_id IS
  'The file import that brought this row in, when it was recorded as one (20261204090000). Information, never money. NULL for every other row.';

-- ── The Trash ───────────────────────────────────────────────────────────────

CREATE TABLE public.deleted_transactions (
  -- The transaction's own id, so a restored row is the row it was.
  id                 uuid PRIMARY KEY,
  user_id            uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  account_id         uuid NOT NULL,
  -- The whole row, as to_jsonb gave it on the day.
  row_data           jsonb NOT NULL,
  -- Its split lines, whole, in order. '[]' for a row that had none.
  splits             jsonb NOT NULL DEFAULT '[]'::jsonb,
  -- The other side, when it was a linked transfer, and the transfer fields
  -- that side had before it was left on its own.
  counterpart_id     uuid,
  counterpart_before jsonb,
  -- BOTH SIDES DELETED. The first delete unlinks the second side (the foreign
  -- key) and the app re-files it as an ordinary row before it is deleted in
  -- turn, so the second entry's own copy is of a row that is no longer a
  -- transfer and names no other side. Its `counterpart_id` is then the first
  -- side, found by that side's entry, and this holds the transfer fields the
  -- row had while it WAS the other side: applied only if it is put back and
  -- linked again.
  own_before         jsonb,
  -- The import an undo removed it from, when that is how it got here.
  import_run_id      uuid,
  deleted_at         timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT deleted_transactions_account_id_user_fkey FOREIGN KEY (account_id, user_id)
    REFERENCES public.accounts (id, user_id) ON DELETE CASCADE
);

CREATE INDEX idx_deleted_transactions_user ON public.deleted_transactions (user_id, deleted_at DESC);
CREATE INDEX idx_deleted_transactions_deleted_at ON public.deleted_transactions (deleted_at);

COMMENT ON TABLE public.deleted_transactions IS
  'The Trash (owner, 3 Dec 2026): a transaction deleted by hand, whole, with its splits, for thirty days. restore_deleted_transaction puts one back; purge_expired_trash removes the old. Created by 20261204090000.';

-- ── Attached files wait with their transaction ──────────────────────────────

ALTER TABLE public.attachments
  ALTER COLUMN transaction_id DROP NOT NULL,
  ADD COLUMN trashed_transaction_id uuid REFERENCES public.deleted_transactions(id) ON DELETE CASCADE,
  ADD CONSTRAINT attachments_one_home CHECK ((transaction_id IS NULL) <> (trashed_transaction_id IS NULL));

CREATE INDEX idx_attachments_trashed ON public.attachments (trashed_transaction_id)
  WHERE trashed_transaction_id IS NOT NULL;

COMMENT ON COLUMN public.attachments.trashed_transaction_id IS
  'Set while the file''s transaction is in the Trash; transaction_id is NULL then. Exactly one of the two is set (attachments_one_home).';

-- Into the trash: only inside delete_transaction_atomic, which has already
-- written the trash entry these rows will hang from.
CREATE FUNCTION public.transactions_trash_attachments()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF current_setting('reckley.trashing', true) = 'on' THEN
    UPDATE public.attachments a
    SET trashed_transaction_id = OLD.id, transaction_id = NULL
    WHERE a.transaction_id = OLD.id;
  END IF;
  RETURN OLD;
END;
$$;

REVOKE ALL ON FUNCTION public.transactions_trash_attachments() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER transactions_trash_attachments
  BEFORE DELETE ON public.transactions
  FOR EACH ROW EXECUTE FUNCTION public.transactions_trash_attachments();

-- Out of the trash: only inside restore_deleted_transaction, which has
-- already put the transaction back. Any other delete of a trash entry
-- (emptied by hand, expired) lets the attachment rows cascade away.
CREATE FUNCTION public.deleted_transactions_return_attachments()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF current_setting('reckley.untrashing', true) = 'on' THEN
    UPDATE public.attachments a
    SET transaction_id = OLD.id, trashed_transaction_id = NULL
    WHERE a.trashed_transaction_id = OLD.id;
  END IF;
  RETURN OLD;
END;
$$;

REVOKE ALL ON FUNCTION public.deleted_transactions_return_attachments() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER deleted_transactions_return_attachments
  BEFORE DELETE ON public.deleted_transactions
  FOR EACH ROW EXECUTE FUNCTION public.deleted_transactions_return_attachments();

-- ── Row security: the owner, and nobody else ────────────────────────────────
ALTER TABLE public.import_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.deleted_transactions ENABLE ROW LEVEL SECURITY;

CREATE POLICY import_runs_select_own ON public.import_runs
  FOR SELECT TO authenticated USING (user_id = public.requesting_user_id());
CREATE POLICY import_runs_insert_own ON public.import_runs
  FOR INSERT TO authenticated WITH CHECK (user_id = public.requesting_user_id());
CREATE POLICY import_runs_update_own ON public.import_runs
  FOR UPDATE TO authenticated
  USING (user_id = public.requesting_user_id())
  WITH CHECK (user_id = public.requesting_user_id());
CREATE POLICY import_runs_delete_own ON public.import_runs
  FOR DELETE TO authenticated USING (user_id = public.requesting_user_id());

CREATE POLICY deleted_transactions_select_own ON public.deleted_transactions
  FOR SELECT TO authenticated USING (user_id = public.requesting_user_id());
CREATE POLICY deleted_transactions_insert_own ON public.deleted_transactions
  FOR INSERT TO authenticated WITH CHECK (user_id = public.requesting_user_id());
CREATE POLICY deleted_transactions_update_own ON public.deleted_transactions
  FOR UPDATE TO authenticated
  USING (user_id = public.requesting_user_id())
  WITH CHECK (user_id = public.requesting_user_id());
CREATE POLICY deleted_transactions_delete_own ON public.deleted_transactions
  FOR DELETE TO authenticated USING (user_id = public.requesting_user_id());

-- Naming anon explicitly: REVOKE FROM PUBLIC alone does not remove Supabase's
-- named default grant to anon (the 20260725120000 trap).
REVOKE ALL ON TABLE public.import_runs, public.deleted_transactions FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.import_runs, public.deleted_transactions TO authenticated;
GRANT ALL ON TABLE public.import_runs, public.deleted_transactions TO service_role;

-- An account with no plan cannot record a new import (it cannot import).
-- The Trash carries no plan guard of its own: an entry is only ever written
-- beside a transaction delete, which the ledger's own guard already judges,
-- and emptying the Trash is not editing the ledger.
CREATE TRIGGER import_runs_need_a_plan
  BEFORE INSERT OR UPDATE ON public.import_runs
  FOR EACH STATEMENT EXECUTE FUNCTION public.refuse_write_without_plan();

-- ── The importer names its import ───────────────────────────────────────────
-- Copied exactly from 20260810090000_imported_rows_arrive_new.sql, the newest
-- file that defines it, with three additions marked "ADDED by 20261204090000".
-- Grants and the comment are untouched by CREATE OR REPLACE.

CREATE OR REPLACE FUNCTION public.import_transactions_atomic(
  p_user_id uuid,
  p_account_id uuid,
  p_rows jsonb
)
RETURNS jsonb
LANGUAGE plpgsql SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  r jsonb;
  v_tx public.transactions;
  v_sum numeric := 0;
  v_inserted integer := 0;
  -- Rows Postgres refused as a repeat of a row this user already has under the
  -- same import id. Returned, never swallowed: to the caller these rows ARE in
  -- the account, and a count of them is the difference between "already landed"
  -- and "lost".
  v_skipped integer := 0;
  v_before public.accounts;
  v_after public.accounts;
  -- Provenance shape, measured over the whole request before anything is
  -- written.
  v_rows integer := 0;
  v_keyed integer := 0;
  v_half_keyed integer := 0;
  v_distinct_keys integer := 0;
  v_longest_id integer := 0;
  v_longest_source integer := 0;
BEGIN
  IF p_rows IS NULL OR jsonb_typeof(p_rows) <> 'array' THEN
    RAISE EXCEPTION 'p_rows must be a jsonb array' USING ERRCODE = '22023';
  END IF;

  -- ── Provenance validation ────────────────────────────────────────────────
  -- All of it BEFORE the first insert, so a malformed request is refused whole
  -- rather than half-written. `btrim`+`NULLIF` so a blank string means "not
  -- stated" rather than becoming a key that collides with every other blank.
  SELECT count(*),
         count(*) FILTER (WHERE s IS NOT NULL AND i IS NOT NULL),
         count(*) FILTER (WHERE (s IS NULL) <> (i IS NULL)),
         count(DISTINCT (s, i)) FILTER (WHERE s IS NOT NULL AND i IS NOT NULL),
         COALESCE(max(length(i)), 0),
         COALESCE(max(length(s)), 0)
    INTO v_rows, v_keyed, v_half_keyed, v_distinct_keys, v_longest_id, v_longest_source
    FROM (
      SELECT NULLIF(btrim(e.value->>'import_source'), '')    AS s,
             NULLIF(btrim(e.value->>'import_source_id'), '') AS i
        FROM jsonb_array_elements(p_rows) AS e
    ) keys;

  -- A source with no id cannot be deduped and an id with no source cannot be
  -- attributed; the table's own CHECK says the same thing, less legibly.
  IF v_half_keyed > 0 THEN
    RAISE EXCEPTION 'import_provenance_incomplete: % row(s) state one of import_source / import_source_id without the other. Send both or neither.', v_half_keyed
      USING ERRCODE = '22023';
  END IF;

  -- The one failure mode ON CONFLICT DO NOTHING could turn into missing money:
  -- if a caller gave two different rows the same id, the second would be
  -- discarded as a duplicate of the first and counted as "already landed". That
  -- is a client bug, it is not recoverable here, and it must never be quiet.
  IF v_keyed > 0 AND v_distinct_keys <> v_keyed THEN
    RAISE EXCEPTION 'import_provenance_duplicate_in_request: % keyed row(s) carry only % distinct (import_source, import_source_id) pair(s). Two different rows sharing an id would be silently dropped as duplicates.', v_keyed, v_distinct_keys
      USING ERRCODE = '22023';
  END IF;

  -- The index is a btree: an oversized key fails with an internal-sounding
  -- error deep inside the insert loop. Refuse it here, by name. These bounds
  -- are far above every shape the app sends (an OFX FITID key runs to roughly
  -- 60 characters, a post: key to about 50).
  IF v_longest_id > 200 OR v_longest_source > 60 THEN
    RAISE EXCEPTION 'import_provenance_too_long: import_source_id may be at most 200 characters (longest here: %) and import_source at most 60 (longest here: %).', v_longest_id, v_longest_source
      USING ERRCODE = '22023';
  END IF;

  -- Lock + ownership check up front (service role bypasses RLS, so this is the
  -- security boundary). Reused as the "before" snapshot for the balance audit.
  SELECT * INTO v_before
    FROM public.accounts
   WHERE id = p_account_id AND user_id = p_user_id
   FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'account_not_found_or_not_owned'
      USING ERRCODE = 'P0001',
            HINT = 'The account does not exist or does not belong to this user.';
  END IF;

  -- ADDED by 20261204090000: a row may name the import it belongs to. The
  -- import must be this login's, into this account, and not already undone.
  IF EXISTS (
    SELECT 1 FROM jsonb_array_elements(p_rows) AS e
    WHERE NULLIF(e.value->>'import_run_id', '') IS NOT NULL
      AND NOT EXISTS (
        SELECT 1 FROM public.import_runs ir
        WHERE ir.id = (e.value->>'import_run_id')::uuid
          AND ir.user_id = p_user_id
          AND ir.account_id = p_account_id
          AND ir.undone_at IS NULL
      )
  ) THEN
    RAISE EXCEPTION 'import_run_not_found: a row names an import that is not this account''s, or that has been undone.'
      USING ERRCODE = 'P0001';
  END IF;

  FOR r IN SELECT value FROM jsonb_array_elements(p_rows) LOOP
    -- Cleared every iteration: RETURNING writes nothing when the row is
    -- refused, and a stale v_tx would then be counted and audited as an insert
    -- that never happened. Same pattern as import_bank_transactions_atomic.
    v_tx := NULL;

    INSERT INTO public.transactions (
      user_id, account_id, description, amount, type, date,
      category, notes, tags, is_recurring, is_cleared, statement_sequence,
      category_confirmed, needs_review, import_source, import_source_id,
      import_run_id  -- ADDED by 20261204090000
    ) VALUES (
      p_user_id,
      p_account_id,
      r->>'description',
      (r->>'amount')::numeric,
      r->>'type',
      (r->>'date')::date,
      NULLIF(r->>'category', ''),
      NULLIF(r->>'notes', ''),
      CASE WHEN r ? 'tags' AND jsonb_typeof(r->'tags') = 'array'
           THEN ARRAY(SELECT jsonb_array_elements_text(r->'tags'))
           ELSE NULL END,
      COALESCE((r->>'is_recurring')::boolean, false),
      COALESCE((r->>'is_cleared')::boolean, false),
      NULLIF(r->>'statement_sequence', '')::integer,
      COALESCE((r->>'category_confirmed')::boolean, true),
      true,  -- needs_review: a file's rows are new until somebody saves one
      NULLIF(btrim(r->>'import_source'), ''),
      NULLIF(btrim(r->>'import_source_id'), ''),
      NULLIF(r->>'import_run_id', '')::uuid  -- ADDED by 20261204090000
    )
    -- The whole point. Inferred from transactions_import_source_unique, which
    -- the guard above proved is present, unique and non-partial. A row with no
    -- provenance has NULLs here, NULLs never conflict, and it inserts exactly
    -- as it did before this migration existed.
    ON CONFLICT (user_id, import_source, import_source_id) DO NOTHING
    RETURNING * INTO v_tx;

    IF v_tx.id IS NULL THEN
      -- This user already holds this exact source row. It is in the account,
      -- it has already moved the balance once, and it must not do so again.
      -- Nor must it be marked new a second time: a re-posted chunk skips the
      -- row entirely, so a transaction the user has already reviewed cannot be
      -- put back in the "To Review" list by importing the same file again.
      v_skipped := v_skipped + 1;
      CONTINUE;
    END IF;

    PERFORM public.write_financial_audit(
      p_user_id, 'transaction', v_tx.id, 'create', NULL, to_jsonb(v_tx)
    );

    v_sum := v_sum + v_tx.amount;
    v_inserted := v_inserted + 1;
  END LOOP;

  -- One balance effect for the whole batch, over the rows that actually landed,
  -- keeping the ledger invariant (balance = initial_balance + Σ amount).
  -- Audited like every other balance move.
  IF v_inserted > 0 THEN
    UPDATE public.accounts
       SET balance = balance + v_sum,
           updated_at = now()
     WHERE id = p_account_id AND user_id = p_user_id
     RETURNING * INTO v_after;

    PERFORM public.write_financial_audit(
      p_user_id, 'account', p_account_id, 'update',
      to_jsonb(v_before), to_jsonb(v_after)
    );
  END IF;

  -- `idempotent` answers ONE question, for the caller that is about to decide
  -- whether re-posting this request would be safe: did EVERY row of it carry an
  -- id that this database would refuse a second time? It is deliberately a
  -- statement about THIS REQUEST and not about this function's capabilities —
  -- a client that sends no provenance gets `false` and must not retry, even
  -- though the function it just called supports it. An empty request is false
  -- for the same reason: nothing was keyed.
  RETURN jsonb_build_object(
    'inserted', v_inserted,
    'skipped', v_skipped,
    'idempotent', v_rows > 0 AND v_keyed = v_rows
  );
END;
$$;

-- ── A restored ledger names no import ───────────────────────────────────────
-- A backup reads whole rows, so a transaction's copy carries `import_run_id`;
-- `import_runs` is not in a backup, so that id would name a row that is not
-- there and the whole restore would be refused by the foreign key. Stripped,
-- as `connection_id` is for the same reason. Copied exactly from
-- 20261202180000_expected_items.sql, the newest file that defines it, with
-- that one key added (marked). Grants and the comment are untouched.
CREATE OR REPLACE FUNCTION public.restore_user_chunk(
  p_entity  text,
  p_rows    jsonb,
  p_user_id uuid DEFAULT NULL
)
RETURNS bigint
LANGUAGE plpgsql SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_owner    uuid;
  v_clerk    text;
  v_rows     jsonb;
  v_n        bigint := 0;
  -- The table p_entity names, if it names one. Only ever used to READ that
  -- table's defaults; which table is WRITTEN is decided by the chain below.
  v_table    oid;
  -- The SELECT list of that table's applicable defaults, built from the
  -- catalogue. NULL when the table has none, which is the common case.
  v_select   text;
  -- Those defaults, evaluated: {column: value}. Empty until proven otherwise,
  -- so every path through this function that does not fill it in behaves
  -- exactly as this function did before.
  v_defaults jsonb := '{}'::jsonb;
BEGIN
  v_owner := COALESCE(p_user_id, public.requesting_user_id());
  IF v_owner IS NULL THEN
    RAISE EXCEPTION 'owner_unknown: could not establish which login to restore into'
      USING ERRCODE = '42501';
  END IF;

  IF jsonb_typeof(p_rows) <> 'array' THEN
    RAISE EXCEPTION 'rows_not_an_array: each chunk must be a JSON array of whole rows'
      USING ERRCODE = '22023';
  END IF;

  IF jsonb_array_length(p_rows) = 0 THEN
    RETURN 0;
  END IF;

  -- The precondition, checked on the first chunk. accounts always leads the
  -- order, so this fires before a single row lands.
  IF p_entity = 'accounts' AND NOT public.user_financial_data_is_empty(v_owner) THEN
    RAISE EXCEPTION 'restore_target_not_empty: this login already holds data — clear it first, because restoring on top would mix two datasets and silently re-date your history'
      USING ERRCODE = 'P0001',
            HINT = 'Erase everything first, or restore into a fresh login.';
  END IF;

  -- Whitelists the split guard for this transaction so restored split parents
  -- can carry is_split = true. Same mechanism set_transaction_splits uses.
  PERFORM set_config('app.split_rpc', '1', true);

  -- A restore puts a ledger back as it was, dates included (owner, 2 Dec 2026:
  -- "Let the restore through"). The date guard of this file stands aside while
  -- this is set; transaction-local, like app.split_rpc above, so it ends with
  -- this chunk's own transaction. The ONLY line added to 20260819150000's body.
  PERFORM set_config('reckley.restoring', 'on', true);

  -- ── What the past did not know ────────────────────────────────────────────
  -- The defaults this schema would apply to a row that stays silent about a
  -- column — read from the catalogue rather than remembered, so a column added
  -- after this file was written is covered without anybody thinking of it.
  --
  -- Restricted to NOT NULL columns because that is exactly the class whose
  -- omission is FATAL: a nullable column takes the NULL and the row lands, and
  -- filling one in would overwrite a deliberate absence (money that was never
  -- stated, an is_reconciled that means "ask is_cleared").
  --
  -- Restricted to Const defaults, and to columns outside the primary key,
  -- because a generated default invents an identity or a time. See the header.
  --
  -- Not found, not a table, or nothing applicable: v_defaults stays empty and
  -- the merge below is a no-op.
  SELECT c.oid INTO v_table
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
   WHERE n.nspname = 'public' AND c.relname = p_entity AND c.relkind = 'r';

  IF v_table IS NOT NULL THEN
    SELECT string_agg(format('%s AS %I', pg_get_expr(d.adbin, d.adrelid), a.attname), ', '
                      ORDER BY a.attnum)
      INTO v_select
      FROM pg_attribute a
      JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
     WHERE a.attrelid = v_table
       AND a.attnum > 0
       AND NOT a.attisdropped
       AND a.attnotnull
       AND d.adbin::text LIKE '{CONST%'
       AND NOT EXISTS (
             SELECT 1 FROM pg_index i
              WHERE i.indrelid = a.attrelid
                AND i.indisprimary
                AND a.attnum = ANY(i.indkey));

    IF v_select IS NOT NULL THEN
      -- Only ever a SELECT of literals: the filter above admits no expression
      -- that can call anything.
      EXECUTE format('SELECT to_jsonb(d) FROM (SELECT %s) AS d', v_select)
         INTO v_defaults;
    END IF;
  END IF;

  -- Re-own every row to the caller, and strip the columns that must not travel:
  --   plaid_* are GLOBALLY unique, so restoring them collides with whoever
  --     exported the file;
  --   connection_id points at bank_connections, which a backup deliberately
  --     does not carry (it holds credentials);
  --   the two self-references and the transactions<->splits cycle are deferred
  --     to finalize_user_restore because no constraint here is DEFERRABLE.
  --
  -- Then lay the defaults UNDERNEATH the result, which is where the file wins:
  -- `v_defaults || stated` keeps every key the file states, including a
  -- deliberate null on a nullable column, and answers only for keys it does not
  -- state. The subtraction first turns "stated as null on a column that cannot
  -- hold null" into "not stated", because no legal export could have produced
  -- it — see the header. Only keys that carry a default are considered, so a
  -- NOT NULL column WITHOUT one still refuses a null, loudly, as it must.
  SELECT jsonb_agg(
           v_defaults || (stated.doc - ARRAY(
             SELECT k
               FROM jsonb_object_keys(v_defaults) AS k
              WHERE stated.doc -> k = 'null'::jsonb)))
    INTO v_rows
    FROM (
      SELECT CASE p_entity
               WHEN 'accounts' THEN
                 (e - 'plaid_account_id' - 'plaid_connection_id')
                   || jsonb_build_object('user_id', v_owner, 'parent_account_id', NULL)
               WHEN 'transactions' THEN
                 (e - 'plaid_transaction_id' - 'connection_id'
                    - 'external_transaction_id' - 'external_provider'
                    - 'import_run_id')  -- ADDED by 20261204090000
                   || jsonb_build_object('user_id', v_owner,
                                         'linked_transfer_id', NULL,
                                         'linked_transfer_split_id', NULL)
               ELSE
                 e || jsonb_build_object('user_id', v_owner)
             END AS doc
        FROM jsonb_array_elements(p_rows) AS e
    ) AS stated;

  IF p_entity = 'accounts' THEN
    INSERT INTO public.accounts
    SELECT r.* FROM jsonb_populate_recordset(NULL::public.accounts, v_rows) AS r;

  ELSIF p_entity = 'categories' THEN
    -- Sent level by level (type, then sub, then detail) so parent_id always
    -- resolves and categories_user_id_name_parent_id_key cannot be tripped by
    -- two same-named details under different parents.
    INSERT INTO public.categories
    SELECT r.* FROM jsonb_populate_recordset(NULL::public.categories, v_rows) AS r;

  ELSIF p_entity = 'transactions' THEN
    INSERT INTO public.transactions
    SELECT r.* FROM jsonb_populate_recordset(NULL::public.transactions, v_rows) AS r;

  ELSIF p_entity = 'transaction_splits' THEN
    INSERT INTO public.transaction_splits
    SELECT r.* FROM jsonb_populate_recordset(NULL::public.transaction_splits, v_rows) AS r;

  ELSIF p_entity = 'budgets' THEN
    INSERT INTO public.budgets
    SELECT r.* FROM jsonb_populate_recordset(NULL::public.budgets, v_rows) AS r;

  ELSIF p_entity = 'goals' THEN
    INSERT INTO public.goals
    SELECT r.* FROM jsonb_populate_recordset(NULL::public.goals, v_rows) AS r;

  ELSIF p_entity = 'goal_contributions' THEN
    INSERT INTO public.goal_contributions
    SELECT r.* FROM jsonb_populate_recordset(NULL::public.goal_contributions, v_rows) AS r;

  ELSIF p_entity = 'investments' THEN
    INSERT INTO public.investments
    SELECT r.* FROM jsonb_populate_recordset(NULL::public.investments, v_rows) AS r;

  ELSIF p_entity = 'investment_transactions' THEN
    INSERT INTO public.investment_transactions
    SELECT r.* FROM jsonb_populate_recordset(NULL::public.investment_transactions, v_rows) AS r;

  ELSIF p_entity = 'recurring_transactions' THEN
    -- The odd one out: user_id here is TEXT referencing
    -- user_profiles(clerk_user_id), not users(id). The uuid written above would
    -- be the wrong shape AND the wrong identity, so overwrite it again.
    v_clerk := public.requesting_clerk_id();
    IF v_clerk IS NULL THEN
      RAISE EXCEPTION 'clerk_identity_unknown: recurring templates are keyed by sign-in identity and this session has none'
        USING ERRCODE = '42501';
    END IF;
    SELECT jsonb_agg(e || jsonb_build_object('user_id', v_clerk))
      INTO v_rows
      FROM jsonb_array_elements(v_rows) AS e;
    INSERT INTO public.recurring_transactions
    SELECT r.* FROM jsonb_populate_recordset(NULL::public.recurring_transactions, v_rows) AS r;

  ELSIF p_entity = 'notifications' THEN
    INSERT INTO public.notifications
    SELECT r.* FROM jsonb_populate_recordset(NULL::public.notifications, v_rows) AS r;

  ELSIF p_entity = 'dashboard_layouts' THEN
    INSERT INTO public.dashboard_layouts
    SELECT r.* FROM jsonb_populate_recordset(NULL::public.dashboard_layouts, v_rows) AS r;

  ELSIF p_entity = 'widget_preferences' THEN
    INSERT INTO public.widget_preferences
    SELECT r.* FROM jsonb_populate_recordset(NULL::public.widget_preferences, v_rows) AS r;

  ELSIF p_entity = 'suggestion_dismissals' THEN
    INSERT INTO public.suggestion_dismissals
    SELECT r.* FROM jsonb_populate_recordset(NULL::public.suggestion_dismissals, v_rows) AS r;

  ELSIF p_entity = 'custom_reports' THEN
    INSERT INTO public.custom_reports
    SELECT r.* FROM jsonb_populate_recordset(NULL::public.custom_reports, v_rows) AS r;

  ELSIF p_entity = 'forecast_adjustments' THEN
    -- category_id was already rewritten on the client by remapBackupIds — a
    -- plain uuid column, the remapper's own simplest case, which is the whole
    -- reason this table is relational rather than a jsonb keyed by ids. The
    -- generic re-owning arm above is exactly right for it.
    INSERT INTO public.forecast_adjustments
    SELECT r.* FROM jsonb_populate_recordset(NULL::public.forecast_adjustments, v_rows) AS r;

  ELSIF p_entity = 'expected_items' THEN
    -- account_id, counterpart_account_id and category_id were rewritten on the
    -- client by remapBackupIds (plain uuid columns). Added by 20261202180000.
    INSERT INTO public.expected_items
    SELECT r.* FROM jsonb_populate_recordset(NULL::public.expected_items, v_rows) AS r;

  ELSIF p_entity = 'expected_item_says' THEN
    -- account_id and expected_item_id remapped the same way; pattern_subject
    -- holds no id. Restored after expected_items. Added by 20261202180000.
    INSERT INTO public.expected_item_says
    SELECT r.* FROM jsonb_populate_recordset(NULL::public.expected_item_says, v_rows) AS r;

  ELSE
    RAISE EXCEPTION 'restore_entity_unknown: "%" is not something this backup format carries', p_entity
      USING ERRCODE = '22023';
  END IF;

  GET DIAGNOSTICS v_n = ROW_COUNT;
  RETURN v_n;
END;
$$;

-- ── Deleting by hand: into the Trash, then exactly as before ────────────────
-- The body below the trash entry is 20260610150000's, unchanged: the row
-- goes, the balance moves, the audit row is written. Same signature, so the
-- grants stand and a browser running yesterday's code is served.
CREATE OR REPLACE FUNCTION public.delete_transaction_atomic(
  p_id uuid,
  p_user_id uuid DEFAULT NULL
)
RETURNS public.transactions
LANGUAGE plpgsql SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_old public.transactions;
  v_counterpart_id uuid;
  v_counterpart_before jsonb;
  v_own_before jsonb;
BEGIN
  SELECT * INTO v_old
    FROM public.transactions
   WHERE id = p_id
     AND (p_user_id IS NULL OR user_id = p_user_id)
     FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'transaction_not_found' USING ERRCODE = 'P0002';
  END IF;

  -- The other side of a linked transfer, as it stands now: the foreign key
  -- is about to unlink it and the app then re-files it as an ordinary row.
  IF v_old.linked_transfer_id IS NOT NULL THEN
    SELECT jsonb_build_object(
             'type', c.type,
             'category', c.category,
             'transfer_account_id', c.transfer_account_id,
             'category_confirmed', c.category_confirmed,
             'needs_review', c.needs_review)
      INTO v_counterpart_before
      FROM public.transactions c
     WHERE c.id = v_old.linked_transfer_id AND c.user_id = v_old.user_id;
  END IF;

  v_counterpart_id := v_old.linked_transfer_id;

  -- The second side of a pair whose first side is already in the Trash: that
  -- entry named this row as its other side, and kept the fields this row had
  -- while it was one.
  IF v_counterpart_id IS NULL THEN
    SELECT d.id, d.counterpart_before
      INTO v_counterpart_id, v_own_before
      FROM public.deleted_transactions d
     WHERE d.user_id = v_old.user_id AND d.counterpart_id = v_old.id
     ORDER BY d.deleted_at DESC
     LIMIT 1;
  END IF;

  INSERT INTO public.deleted_transactions (
    id, user_id, account_id, row_data, splits, counterpart_id, counterpart_before, own_before
  ) VALUES (
    v_old.id, v_old.user_id, v_old.account_id, to_jsonb(v_old),
    COALESCE((SELECT jsonb_agg(to_jsonb(s) ORDER BY s.sort_order, s.created_at, s.id)
                FROM public.transaction_splits s
               WHERE s.transaction_id = v_old.id), '[]'::jsonb),
    v_counterpart_id, v_counterpart_before, v_own_before
  )
  -- A row put back and deleted again before its old entry was cleared.
  ON CONFLICT (id) DO UPDATE
    SET row_data = EXCLUDED.row_data,
        splits = EXCLUDED.splits,
        counterpart_id = EXCLUDED.counterpart_id,
        counterpart_before = EXCLUDED.counterpart_before,
        own_before = EXCLUDED.own_before,
        import_run_id = NULL,
        deleted_at = now();

  -- The attached files move to the trash entry instead of cascading away.
  PERFORM set_config('reckley.trashing', 'on', true);
  DELETE FROM public.transactions WHERE id = v_old.id;
  PERFORM set_config('reckley.trashing', 'off', true);

  UPDATE public.accounts
     SET balance = balance - v_old.amount,
         updated_at = now()
   WHERE id = v_old.account_id
     AND user_id = v_old.user_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'account_not_found_or_not_owned' USING ERRCODE = 'P0001';
  END IF;

  PERFORM public.write_financial_audit(
    v_old.user_id, 'transaction', v_old.id, 'delete', to_jsonb(v_old), NULL
  );

  RETURN v_old;
END;
$$;

COMMENT ON FUNCTION public.delete_transaction_atomic(uuid, uuid) IS
  'Delete one transaction by hand: the whole row and its splits go to the Trash (deleted_transactions) for thirty days, its attached files wait with it, the balance moves and the delete is audited. For a row the app is taking back, see delete_transaction_for_good.';

-- ── Taking a row back: no Trash ─────────────────────────────────────────────
-- The body 20260610150000 gave delete_transaction_atomic, under a new name.
-- For the app undoing its own half-finished write (a create that failed
-- part-way): that row was never the person's to miss.
CREATE FUNCTION public.delete_transaction_for_good(
  p_id uuid,
  p_user_id uuid DEFAULT NULL
)
RETURNS public.transactions
LANGUAGE plpgsql SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_old public.transactions;
BEGIN
  DELETE FROM public.transactions
   WHERE id = p_id
     AND (p_user_id IS NULL OR user_id = p_user_id)
  RETURNING * INTO v_old;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'transaction_not_found' USING ERRCODE = 'P0002';
  END IF;

  UPDATE public.accounts
     SET balance = balance - v_old.amount,
         updated_at = now()
   WHERE id = v_old.account_id
     AND user_id = v_old.user_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'account_not_found_or_not_owned' USING ERRCODE = 'P0001';
  END IF;

  PERFORM public.write_financial_audit(
    v_old.user_id, 'transaction', v_old.id, 'delete', to_jsonb(v_old), NULL
  );

  RETURN v_old;
END;
$$;

COMMENT ON FUNCTION public.delete_transaction_for_good(uuid, uuid) IS
  'Delete one transaction with no Trash entry: for the app taking back a row it wrote a moment ago and could not finish. Balance and audit as delete_transaction_atomic.';

-- ── Putting one back ────────────────────────────────────────────────────────
CREATE FUNCTION public.restore_deleted_transaction(
  p_id uuid,
  p_user_id uuid
)
RETURNS public.transactions
LANGUAGE plpgsql SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_trash public.deleted_transactions;
  v_data jsonb;
  v_row public.transactions;
  v_relink boolean := false;
BEGIN
  SELECT * INTO v_trash
    FROM public.deleted_transactions
   WHERE id = p_id AND user_id = p_user_id
     FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'trash_entry_not_found: that transaction is not in the Trash.' USING ERRCODE = 'P0002';
  END IF;

  -- The links are rebuilt below from what still exists, never copied: the
  -- other side may be gone, or linked to something else by now.
  v_data := v_trash.row_data - 'linked_transfer_id' - 'linked_transfer_split_id';
  IF (v_data->>'import_run_id') IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.import_runs ir
     WHERE ir.id = (v_data->>'import_run_id')::uuid AND ir.user_id = p_user_id
  ) THEN
    v_data := v_data - 'import_run_id';
  END IF;

  v_row := jsonb_populate_record(NULL::public.transactions, v_data);

  BEGIN
    INSERT INTO public.transactions SELECT (v_row).*;
  EXCEPTION WHEN unique_violation THEN
    RAISE EXCEPTION 'restore_would_duplicate: this transaction has come in again since it was deleted, so putting it back would count it twice.'
      USING ERRCODE = 'P0001';
  END;

  INSERT INTO public.transaction_splits
  SELECT * FROM jsonb_populate_recordset(
    NULL::public.transaction_splits,
    COALESCE((SELECT jsonb_agg(e.value - 'linked_transfer_id')
                FROM jsonb_array_elements(v_trash.splits) AS e), '[]'::jsonb)
  );

  -- A transfer is linked again only when the other side is still there and
  -- still on its own.
  IF v_trash.counterpart_id IS NOT NULL THEN
    v_relink := EXISTS (
      SELECT 1 FROM public.transactions c
       WHERE c.id = v_trash.counterpart_id
         AND c.user_id = p_user_id
         AND c.linked_transfer_id IS NULL
         AND c.linked_transfer_split_id IS NULL
    );
  END IF;

  IF v_relink THEN
    -- Linked again, and (when it was the second side of a pair deleted
    -- whole) a transfer again, as it was while it was the other side.
    UPDATE public.transactions t
       SET linked_transfer_id = v_trash.counterpart_id,
           type = COALESCE(v_trash.own_before->>'type', t.type),
           category = CASE WHEN v_trash.own_before ? 'category'
                           THEN v_trash.own_before->>'category' ELSE t.category END,
           transfer_account_id = CASE WHEN v_trash.own_before ? 'transfer_account_id'
                                      THEN NULLIF(v_trash.own_before->>'transfer_account_id', '')::uuid
                                      ELSE t.transfer_account_id END,
           category_confirmed = COALESCE((v_trash.own_before->>'category_confirmed')::boolean, t.category_confirmed),
           needs_review = COALESCE((v_trash.own_before->>'needs_review')::boolean, t.needs_review)
     WHERE t.id = p_id
     RETURNING * INTO v_row;

    UPDATE public.transactions c
       SET linked_transfer_id = p_id,
           type = COALESCE(v_trash.counterpart_before->>'type', c.type),
           category = CASE WHEN v_trash.counterpart_before ? 'category'
                           THEN v_trash.counterpart_before->>'category' ELSE c.category END,
           transfer_account_id = CASE WHEN v_trash.counterpart_before ? 'transfer_account_id'
                                      THEN NULLIF(v_trash.counterpart_before->>'transfer_account_id', '')::uuid
                                      ELSE c.transfer_account_id END,
           category_confirmed = COALESCE((v_trash.counterpart_before->>'category_confirmed')::boolean, c.category_confirmed),
           needs_review = COALESCE((v_trash.counterpart_before->>'needs_review')::boolean, c.needs_review),
           updated_at = now()
     WHERE c.id = v_trash.counterpart_id AND c.user_id = p_user_id;
  END IF;

  UPDATE public.accounts
     SET balance = balance + v_row.amount,
         updated_at = now()
   WHERE id = v_row.account_id
     AND user_id = p_user_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'account_not_found_or_not_owned' USING ERRCODE = 'P0001';
  END IF;

  -- The bank's copy is no longer "deleted by the owner".
  IF NULLIF(btrim(COALESCE(v_row.external_transaction_id, '')), '') IS NOT NULL THEN
    DELETE FROM public.deleted_feed_transactions t
     WHERE t.user_id = p_user_id
       AND t.external_transaction_id = v_row.external_transaction_id
       AND t.connection_id IS NOT DISTINCT FROM v_row.connection_id;
  END IF;

  PERFORM public.write_financial_audit(
    p_user_id, 'transaction', v_row.id, 'create', NULL, to_jsonb(v_row)
  );

  -- Its attached files come back with it; then the entry is done.
  PERFORM set_config('reckley.untrashing', 'on', true);
  DELETE FROM public.deleted_transactions WHERE id = p_id AND user_id = p_user_id;
  PERFORM set_config('reckley.untrashing', 'off', true);

  RETURN v_row;
END;
$$;

COMMENT ON FUNCTION public.restore_deleted_transaction(uuid, uuid) IS
  'Put a transaction back from the Trash exactly as it was: the row under its own id, its splits, its attached files, the balance, the feed''s tombstone lifted, and its transfer linked again when the other side is still there and unlinked. Refused as restore_would_duplicate when the same row has come in again.';

-- ── Undoing an import ───────────────────────────────────────────────────────
CREATE FUNCTION public.undo_import_run(
  p_run_id uuid,
  p_user_id uuid,
  p_ids uuid[]
)
RETURNS integer
LANGUAGE plpgsql SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_id uuid;
  v_n integer := 0;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.import_runs ir WHERE ir.id = p_run_id AND ir.user_id = p_user_id) THEN
    RAISE EXCEPTION 'import_run_not_found: that import is not in this account.' USING ERRCODE = 'P0002';
  END IF;

  -- Only rows this import brought in, whatever the caller sent.
  IF EXISTS (
    SELECT 1 FROM unnest(COALESCE(p_ids, '{}'::uuid[])) AS wanted(id)
     WHERE NOT EXISTS (
       SELECT 1 FROM public.transactions t
        WHERE t.id = wanted.id AND t.user_id = p_user_id AND t.import_run_id = p_run_id
     )
  ) THEN
    RAISE EXCEPTION 'import_row_not_in_run: one of those transactions did not come from this import, or is no longer in the ledger.'
      USING ERRCODE = 'P0001';
  END IF;

  FOR v_id IN SELECT DISTINCT wanted.id FROM unnest(COALESCE(p_ids, '{}'::uuid[])) AS wanted(id) LOOP
    PERFORM public.delete_transaction_atomic(v_id, p_user_id);
    v_n := v_n + 1;
  END LOOP;

  UPDATE public.deleted_transactions
     SET import_run_id = p_run_id
   WHERE id = ANY (COALESCE(p_ids, '{}'::uuid[])) AND user_id = p_user_id;

  UPDATE public.import_runs
     SET undone_at = COALESCE(undone_at, now())
   WHERE id = p_run_id AND user_id = p_user_id;

  RETURN v_n;
END;
$$;

COMMENT ON FUNCTION public.undo_import_run(uuid, uuid, uuid[]) IS
  'Undo one file import: the chosen rows it brought in go to the Trash in a single transaction (so each can be put back), and the import is marked undone. Refuses a row that did not come from that import.';

-- ── Thirty days ─────────────────────────────────────────────────────────────
CREATE FUNCTION public.purge_expired_trash()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_n integer;
BEGIN
  DELETE FROM public.deleted_transactions d
   WHERE d.deleted_at < now() - interval '30 days';
  GET DIAGNOSTICS v_n = ROW_COUNT;
  RETURN v_n;
END;
$$;

COMMENT ON FUNCTION public.purge_expired_trash() IS
  'Remove Trash entries older than thirty days (owner, 3 Dec 2026), for every account. Their attached files cascade away and are queued for removal. Called daily by the server (api/cron/trash).';

REVOKE ALL ON FUNCTION public.purge_expired_trash() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.purge_expired_trash() TO service_role;

REVOKE ALL ON FUNCTION
  public.delete_transaction_for_good(uuid, uuid),
  public.restore_deleted_transaction(uuid, uuid),
  public.undo_import_run(uuid, uuid, uuid[])
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION
  public.delete_transaction_for_good(uuid, uuid),
  public.restore_deleted_transaction(uuid, uuid),
  public.undo_import_run(uuid, uuid, uuid[])
  TO authenticated, service_role;
