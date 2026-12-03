-- ATTACHMENTS, KEPT WITH THE ACCOUNT. ADDITIVE: two new tables, one storage
-- bucket and its two policies, three functions. No existing row, column or
-- constraint changes.
--
-- Owner's rulings, 3 Dec 2026: a file attached to a transaction is stored on
-- the server, in this project's own storage, and not in one browser. Pictures
-- and PDFs only, 10 MB a file, 1 GB per account. Nothing is read out of the
-- file and nothing is guessed from it: an attachment is a file, its name, and
-- the transaction it belongs to. Both plans attach; an account whose plan has
-- ended can still see, download and delete what it has, and cannot add.
--
-- ── WHERE THE BYTES ARE, AND WHERE THE FACTS ARE ────────────────────────────
-- The file is an object in the private bucket `attachments`, named
-- `<users.id>/<attachments.id>`. Its name, type and size, and which
-- transaction it belongs to, are a row in `public.attachments`. The row is
-- the truth: an object with no row is rubbish to be removed, and a row is
-- shown to a person only once its object is known to exist (`uploaded_at`).
--
-- ── THE ORDER OF AN UPLOAD ──────────────────────────────────────────────────
--   1. the browser inserts the row, unconfirmed, claiming a size;
--   2. it uploads the object, which storage admits only for an unconfirmed
--      row of the caller's own, and only up to the bucket's 10 MB;
--   3. it calls `confirm_attachment`, which reads the size storage recorded
--      (never the claim) and stamps `uploaded_at`.
-- A browser that dies between the steps leaves an unconfirmed row; the hourly
-- sweep (api/cron/attachment-sweep) deletes those after a day.
--
-- ── THE ALLOWANCE IS KEPT HERE, NOT IN THE APP ──────────────────────────────
-- The browser writes straight to this database, so a limit in the app alone
-- is a limit a script with a sign-in walks past. The insert trigger refuses a
-- row that would take the account past 1 GB (`attachment_allowance_full`),
-- and the confirmation refuses again with the real size. A browser cannot
-- update a row at all: there is no UPDATE grant. At most twenty rows may be
-- unconfirmed at once, so the day an abandoned upload lives is bounded too.
--
-- ── A BROWSER NEVER DELETES A FILE ──────────────────────────────────────────
-- It deletes the ROW. Every deleted row, however it went (by hand, with its
-- transaction, in "delete all my data", with the account), leaves its
-- object's name in `attachment_removals`, and the server removes the object
-- through the storage API, which is the only way that also removes the bytes.
-- So storage needs no DELETE policy, and a cascade cannot strand a file.
--
-- ── WHAT GOES WITH WHAT ─────────────────────────────────────────────────────
-- * A transaction deleted: its attachments go with it.
-- * The ledger erased (wipe_user_financial_data), which a restore does first:
--   the transactions go, and the attachments follow. A backup file holds no
--   attachments, so a restore does not bring them back.
-- * A person deleted: user_id cascades.
--
-- ── THE PLAN GUARD, FOR ADDING ONLY ─────────────────────────────────────────
-- The ledger tables refuse INSERT, UPDATE and DELETE from an account with no
-- plan. This table refuses INSERT alone: deleting a file is not editing the
-- ledger, and the owner ruled that it stays possible.
--
-- Apply with `npm run db:migrate` from the worktree (supabase/migrations/README.md).

DO $$
BEGIN
  IF to_regprocedure('public.requesting_user_id()') IS NULL THEN
    RAISE EXCEPTION 'wrong_base_missing_requesting_user_id: owner-only policies cannot be expressed on this database.'
      USING ERRCODE = 'P0001',
            HINT = 'Apply the migrations in order with `npm run db:migrate`.';
  END IF;
  IF to_regprocedure('public.refuse_write_without_plan()') IS NULL
     OR to_regprocedure('public.requesting_user_holds_plan()') IS NULL THEN
    RAISE EXCEPTION 'wrong_base_missing_plan_guard: 20261130120000 has not been applied.'
      USING ERRCODE = 'P0001',
            HINT = 'Apply the migrations in order with `npm run db:migrate`.';
  END IF;
  IF to_regclass('storage.objects') IS NULL OR to_regclass('storage.buckets') IS NULL THEN
    RAISE EXCEPTION 'wrong_base_missing_storage: this database has no storage schema, so there is nowhere to keep a file.'
      USING ERRCODE = 'P0001';
  END IF;
  IF to_regclass('public.attachments') IS NOT NULL OR to_regclass('public.attachment_removals') IS NOT NULL THEN
    RAISE EXCEPTION 'attachments_already_exists: this migration has already been applied and must not run twice.'
      USING ERRCODE = 'P0001',
            HINT = 'If something needs changing, write a new migration for it.';
  END IF;
END
$$;

-- ── The facts about a file ──────────────────────────────────────────────────

CREATE TABLE public.attachments (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id        uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  -- transactions carries no (id, user_id) anchor, so the key is plain and the
  -- insert trigger checks whose transaction it is.
  transaction_id uuid NOT NULL REFERENCES public.transactions(id) ON DELETE CASCADE,
  file_name      text NOT NULL CHECK (char_length(btrim(file_name)) BETWEEN 1 AND 255),
  mime_type      text NOT NULL CHECK (mime_type IN (
                   'image/jpeg', 'image/png', 'image/webp', 'image/gif',
                   'image/heic', 'image/heif', 'application/pdf')),
  -- Claimed by the browser on insert; replaced by what storage recorded when
  -- the upload is confirmed. 10 MB, as the bucket.
  size_bytes     bigint NOT NULL CHECK (size_bytes BETWEEN 1 AND 10485760),
  -- NULL until the object is known to exist. A person is shown confirmed rows.
  uploaded_at    timestamptz,
  created_at     timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_attachments_user ON public.attachments (user_id);
CREATE INDEX idx_attachments_transaction ON public.attachments (transaction_id);

COMMENT ON TABLE public.attachments IS
  'A file attached to a transaction (owner, 3 Dec 2026): its name, type and size. The bytes are the storage object attachments/<user_id>/<id>. Shown once uploaded_at is set. Created by 20261203180000.';

-- ── Objects waiting to be removed from storage ──────────────────────────────

CREATE TABLE public.attachment_removals (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  object_name text NOT NULL,
  queued_at   timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE public.attachment_removals IS
  'The storage object of every deleted attachment row, waiting for the server to remove it through the storage API (api/_lib/attachment-sweep). Service role only. Created by 20261203180000.';

-- ── The rules of an insert ──────────────────────────────────────────────────

CREATE FUNCTION public.attachments_before_insert()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  -- 1 GB per account (owner, 3 Dec 2026). The app's copy is
  -- src/services/attachments/attachmentRules.ts.
  c_allowance constant bigint := 1073741824;
  c_pending   constant integer := 20;
  v_used      bigint;
  v_pending   integer;
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.transactions t
    WHERE t.id = NEW.transaction_id AND t.user_id = NEW.user_id
  ) THEN
    RAISE EXCEPTION 'attachment_transaction_not_found: that transaction is not in this account.'
      USING ERRCODE = 'P0001';
  END IF;

  -- A row always starts unconfirmed, whoever writes it.
  NEW.uploaded_at := NULL;
  NEW.created_at := now();

  -- One account's inserts and confirmations run one at a time, so two cannot
  -- both fit into the last of the allowance.
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('attachments:' || NEW.user_id::text, 0));

  SELECT COALESCE(sum(a.size_bytes), 0), count(*) FILTER (WHERE a.uploaded_at IS NULL)
    INTO v_used, v_pending
  FROM public.attachments a
  WHERE a.user_id = NEW.user_id;

  IF v_pending >= c_pending THEN
    RAISE EXCEPTION 'attachment_uploads_unfinished: too many uploads were started and not finished. Try again in a few minutes.'
      USING ERRCODE = 'P0001';
  END IF;

  IF v_used + NEW.size_bytes > c_allowance THEN
    RAISE EXCEPTION 'attachment_allowance_full: this file would take the account past its 1 GB of attachments. Delete some to make room.'
      USING ERRCODE = 'P0001';
  END IF;

  RETURN NEW;
END;
$$;

COMMENT ON FUNCTION public.attachments_before_insert() IS
  'Row trigger on attachments: the transaction must be the same account''s, the row starts unconfirmed, at most twenty may be unconfirmed, and the account may not pass 1 GB (attachment_allowance_full).';

REVOKE ALL ON FUNCTION public.attachments_before_insert() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER attachments_before_insert
  BEFORE INSERT ON public.attachments
  FOR EACH ROW EXECUTE FUNCTION public.attachments_before_insert();

-- ── A deleted row leaves its object's name behind ───────────────────────────

CREATE FUNCTION public.attachments_queue_removal()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  INSERT INTO public.attachment_removals (object_name)
  VALUES (OLD.user_id::text || '/' || OLD.id::text);
  RETURN OLD;
END;
$$;

COMMENT ON FUNCTION public.attachments_queue_removal() IS
  'Row trigger on attachments: queues the storage object of a deleted row for the server to remove.';

REVOKE ALL ON FUNCTION public.attachments_queue_removal() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER attachments_queue_removal
  AFTER DELETE ON public.attachments
  FOR EACH ROW EXECUTE FUNCTION public.attachments_queue_removal();

-- ── Confirming an upload ────────────────────────────────────────────────────

CREATE FUNCTION public.confirm_attachment(p_id uuid)
RETURNS timestamptz
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  c_allowance constant bigint := 1073741824;
  v_owner     uuid := public.requesting_user_id();
  v_row       public.attachments%ROWTYPE;
  v_size      bigint;
  v_others    bigint;
  v_now       timestamptz := now();
BEGIN
  IF v_owner IS NULL THEN
    RAISE EXCEPTION 'not_signed_in: sign in to attach a file.' USING ERRCODE = 'P0001';
  END IF;

  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('attachments:' || v_owner::text, 0));

  SELECT * INTO v_row FROM public.attachments a
  WHERE a.id = p_id AND a.user_id = v_owner
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'attachment_not_found: that attachment is not in this account.' USING ERRCODE = 'P0001';
  END IF;
  IF v_row.uploaded_at IS NOT NULL THEN
    RETURN v_row.uploaded_at;
  END IF;

  -- What storage recorded, never what the browser claimed.
  SELECT (o.metadata ->> 'size')::bigint INTO v_size
  FROM storage.objects o
  WHERE o.bucket_id = 'attachments'
    AND o.name = v_owner::text || '/' || p_id::text;
  IF v_size IS NULL THEN
    RAISE EXCEPTION 'attachment_file_missing: the file did not arrive. Try attaching it again.' USING ERRCODE = 'P0001';
  END IF;
  IF v_size < 1 OR v_size > 10485760 THEN
    RAISE EXCEPTION 'attachment_too_large: a file can be up to 10 MB.' USING ERRCODE = 'P0001';
  END IF;

  SELECT COALESCE(sum(a.size_bytes), 0) INTO v_others
  FROM public.attachments a
  WHERE a.user_id = v_owner AND a.id <> p_id;
  IF v_others + v_size > c_allowance THEN
    RAISE EXCEPTION 'attachment_allowance_full: this file would take the account past its 1 GB of attachments. Delete some to make room.'
      USING ERRCODE = 'P0001';
  END IF;

  UPDATE public.attachments a
  SET size_bytes = v_size, uploaded_at = v_now
  WHERE a.id = p_id;
  RETURN v_now;
END;
$$;

COMMENT ON FUNCTION public.confirm_attachment(uuid) IS
  'Marks the caller''s attachment as uploaded, once its storage object exists, taking the size storage recorded. Refuses a file that takes the account past 1 GB. The only way a browser changes an attachments row.';

REVOKE ALL ON FUNCTION public.confirm_attachment(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.confirm_attachment(uuid) TO authenticated, service_role;

-- ── Row security: the owner, and nobody else ────────────────────────────────
ALTER TABLE public.attachments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.attachment_removals ENABLE ROW LEVEL SECURITY;

CREATE POLICY attachments_select_own ON public.attachments
  FOR SELECT TO authenticated USING (user_id = public.requesting_user_id());
CREATE POLICY attachments_insert_own ON public.attachments
  FOR INSERT TO authenticated WITH CHECK (user_id = public.requesting_user_id());
CREATE POLICY attachments_delete_own ON public.attachments
  FOR DELETE TO authenticated USING (user_id = public.requesting_user_id());

-- Naming anon explicitly: REVOKE FROM PUBLIC alone does not remove Supabase's
-- named default grant to anon (the 20260725120000 trap). No UPDATE for a
-- browser: confirm_attachment is the one change, and it is the server's.
REVOKE ALL ON TABLE public.attachments, public.attachment_removals FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, DELETE ON TABLE public.attachments TO authenticated;
GRANT ALL ON TABLE public.attachments, public.attachment_removals TO service_role;

-- ── An account with no plan cannot ADD (20261130120000) ─────────────────────
CREATE TRIGGER attachments_need_a_plan
  BEFORE INSERT ON public.attachments
  FOR EACH STATEMENT EXECUTE FUNCTION public.refuse_write_without_plan();

-- ── The bucket, and who may reach an object in it ───────────────────────────
-- Private; 10 MB a file; pictures and PDFs. Storage enforces both limits on
-- the upload itself, whatever the row claimed.
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'attachments', 'attachments', false, 10485760,
  ARRAY['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/heic', 'image/heif', 'application/pdf']
);

-- Reading: anything in the caller's own folder.
CREATE POLICY attachments_read_own ON storage.objects
  FOR SELECT TO authenticated
  USING (
    bucket_id = 'attachments'
    AND (storage.foldername(objects.name))[1] = public.requesting_user_id()::text
  );

-- Uploading: only the object of an unconfirmed row of the caller's own, and
-- only while the account holds a plan. No row, no upload; so the allowance
-- the row was admitted under is the allowance the bytes are held to.
CREATE POLICY attachments_upload_own_unconfirmed ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'attachments'
    AND public.requesting_user_holds_plan()
    AND EXISTS (
      SELECT 1 FROM public.attachments a
      WHERE a.user_id = public.requesting_user_id()
        AND a.uploaded_at IS NULL
        AND objects.name = a.user_id::text || '/' || a.id::text
    )
  );

-- No UPDATE and no DELETE policy: a browser cannot overwrite or remove an
-- object. The server removes them from attachment_removals.
