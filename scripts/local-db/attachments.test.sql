-- Attachments kept with the account (20261203180000_attachments.sql).
--
-- Proves, against the real schema and as the role a browser arrives as, that:
--
--   (a) the owner can add a row for their own transaction; it starts
--       unconfirmed whatever it claims, and a browser cannot update it;
--   (b) storage admits an upload only for an unconfirmed row of the caller's
--       own, under exactly that row's name;
--   (c) confirming needs the file to be there, takes the size storage
--       recorded and not the claim, and closes the row to further uploads;
--   (d) another login's rows and objects are invisible, cannot be deleted
--       (nothing is touched) and cannot be confirmed;
--   (e) no row can name another login's transaction;
--   (f) the CHECKs hold: pictures and PDFs, 10 MB;
--   (g) an account with no plan reads and deletes what it has, and is refused
--       a new row (`plan_required`) and a new upload;
--   (h) every deleted row, by hand, with its transaction, in the wipe and
--       with the person, leaves its object's name for the server;
--   (i) the account cannot pass 1 GB, at the insert or at the confirmation,
--       and cannot hold more than twenty unfinished uploads;
--   (j) a browser cannot read the removal queue.
--
-- The checks run under `SET ROLE authenticated`. A superuser is exempt from row
-- security and from the plan guard, so a proof run as postgres would pass with
-- both deleted. `storage` here is scripts/local-db/up.sh's stand-in: the same
-- two tables and helper the migration's policies are written against.
\set ON_ERROR_STOP on
\timing off

\set U_OWN   '''af000000-0000-0000-0000-000000000001'''
\set U_OTHER '''af000000-0000-0000-0000-000000000002'''
\set U_NONE  '''af000000-0000-0000-0000-000000000003'''
\set U_GONE  '''af000000-0000-0000-0000-000000000004'''

-- ── Teardown ────────────────────────────────────────────────────────────────
RESET ROLE;
SELECT set_config('request.jwt.claims', '', false) IS NOT NULL AS claim_cleared;
DELETE FROM public.transactions        WHERE user_id IN (:U_OWN, :U_OTHER, :U_NONE, :U_GONE);
DELETE FROM public.financial_audit_log WHERE user_id IN (:U_OWN, :U_OTHER, :U_NONE, :U_GONE);
DELETE FROM public.users WHERE clerk_id LIKE 'clerk_attach_%';
DELETE FROM storage.objects WHERE bucket_id = 'attachments';
DELETE FROM public.attachment_removals;

-- ── Four logins: three on their sign-up trial, one with no plan ─────────────
INSERT INTO public.users (id, clerk_id, email) VALUES
  (:U_OWN,   'clerk_attach_own',   'attach-own@example.test'),
  (:U_OTHER, 'clerk_attach_other', 'attach-other@example.test'),
  (:U_NONE,  'clerk_attach_none',  'attach-none@example.test'),
  (:U_GONE,  'clerk_attach_gone',  'attach-gone@example.test');
DELETE FROM public.subscriptions WHERE user_id = :U_NONE;

INSERT INTO public.accounts (id, user_id, name, type, balance, initial_balance) VALUES
  ('af100000-0000-0000-0000-000000000001', :U_OWN,   'Current', 'checking', 0, 0),
  ('af100000-0000-0000-0000-000000000002', :U_OTHER, 'Current', 'checking', 0, 0),
  ('af100000-0000-0000-0000-000000000003', :U_NONE,  'Current', 'checking', 0, 0),
  ('af100000-0000-0000-0000-000000000004', :U_GONE,  'Current', 'checking', 0, 0);

INSERT INTO public.transactions (id, user_id, account_id, description, amount, type, date) VALUES
  ('af200000-0000-0000-0000-000000000001', :U_OWN,   'af100000-0000-0000-0000-000000000001', 'Boiler repair', -1.00, 'expense', public.ledger_today() - 5),
  ('af200000-0000-0000-0000-000000000002', :U_OWN,   'af100000-0000-0000-0000-000000000001', 'To be deleted', -1.00, 'expense', public.ledger_today() - 5),
  ('af200000-0000-0000-0000-000000000003', :U_OTHER, 'af100000-0000-0000-0000-000000000002', 'Theirs', -1.00, 'expense', public.ledger_today() - 5),
  ('af200000-0000-0000-0000-000000000004', :U_NONE,  'af100000-0000-0000-0000-000000000003', 'Lapsed', -1.00, 'expense', public.ledger_today() - 5),
  ('af200000-0000-0000-0000-000000000005', :U_GONE,  'af100000-0000-0000-0000-000000000004', 'Leaving', -1.00, 'expense', public.ledger_today() - 5);

-- The other login's, the planless login's and the leaving login's files,
-- written as the server (this session is postgres: exempt), each with its
-- object and confirmed.
INSERT INTO public.attachments (id, user_id, transaction_id, file_name, mime_type, size_bytes) VALUES
  ('af300000-0000-0000-0000-000000000003', :U_OTHER, 'af200000-0000-0000-0000-000000000003', 'theirs.pdf', 'application/pdf', 1000),
  ('af300000-0000-0000-0000-000000000004', :U_NONE,  'af200000-0000-0000-0000-000000000004', 'kept.pdf',   'application/pdf', 1000),
  ('af300000-0000-0000-0000-000000000005', :U_GONE,  'af200000-0000-0000-0000-000000000005', 'going.pdf',  'application/pdf', 1000),
  ('af300000-0000-0000-0000-000000000006', :U_OTHER, 'af200000-0000-0000-0000-000000000003', 'theirs-unfinished.pdf', 'application/pdf', 1000);
INSERT INTO storage.objects (bucket_id, name, metadata) VALUES
  ('attachments', 'af000000-0000-0000-0000-000000000002/af300000-0000-0000-0000-000000000003', '{"size": 1000}'),
  ('attachments', 'af000000-0000-0000-0000-000000000003/af300000-0000-0000-0000-000000000004', '{"size": 1000}'),
  ('attachments', 'af000000-0000-0000-0000-000000000004/af300000-0000-0000-0000-000000000005', '{"size": 1000}');
UPDATE public.attachments SET uploaded_at = now()
  WHERE id IN ('af300000-0000-0000-0000-000000000003', 'af300000-0000-0000-0000-000000000004', 'af300000-0000-0000-0000-000000000005');

SELECT
  (SELECT count(*) FROM public.subscriptions WHERE user_id = :U_OWN AND status = 'trialing') = 1 AS seed_present,
  (SELECT count(*) FROM public.subscriptions WHERE user_id = :U_NONE) = 0 AS seed_no_plan_has_no_row_correct,
  (SELECT count(*) FROM storage.buckets WHERE id = 'attachments' AND NOT public AND file_size_limit = 10485760) = 1
    AS seed_the_bucket_is_private_and_capped_correct;

-- Runs one statement as whoever calls it and says how it went: 'ok', or the
-- name in front of the error's first colon (or the constraint it named).
CREATE OR REPLACE FUNCTION public.zz_attach_spec_try(p_sql text) RETURNS text
LANGUAGE plpgsql AS $f$
DECLARE
  v_constraint text;
BEGIN
  EXECUTE p_sql;
  RETURN 'ok';
EXCEPTION WHEN OTHERS THEN
  GET STACKED DIAGNOSTICS v_constraint = CONSTRAINT_NAME;
  RETURN COALESCE(NULLIF(v_constraint, ''), split_part(SQLERRM, ':', 1));
END
$f$;
GRANT EXECUTE ON FUNCTION public.zz_attach_spec_try(text) TO authenticated, service_role;

-- How many rows a statement touched, run as whoever calls it.
CREATE OR REPLACE FUNCTION public.zz_attach_spec_count(p_sql text) RETURNS bigint
LANGUAGE plpgsql AS $f$
DECLARE
  v_n bigint;
BEGIN
  EXECUTE p_sql;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  RETURN v_n;
END
$f$;
GRANT EXECUTE ON FUNCTION public.zz_attach_spec_count(text) TO authenticated, service_role;

-- What Supabase grants and this harness does not: given for the tables this
-- file touches and taken back at the end, so no other file inherits them.
GRANT USAGE ON SCHEMA public TO authenticated, service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.accounts, public.transactions, public.categories,
  public.budgets, public.goals, public.investments, public.custom_reports, public.suggestion_dismissals,
  public.forecast_adjustments, public.dashboard_layouts, public.widget_preferences, public.notifications
  TO authenticated, service_role;

SET ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"sub":"clerk_attach_own","role":"authenticated"}', false) IS NOT NULL AS as_owner;

-- ── (a) The owner's own row ─────────────────────────────────────────────────
SELECT
  public.zz_attach_spec_try($q$INSERT INTO public.attachments (id, user_id, transaction_id, file_name, mime_type, size_bytes, uploaded_at)
    VALUES ('af300000-0000-0000-0000-000000000001', 'af000000-0000-0000-0000-000000000001', 'af200000-0000-0000-0000-000000000001',
            'invoice.pdf', 'application/pdf', 100, now())$q$) = 'ok'
    AS a_owner_adds_a_row_correct;
SELECT
  (SELECT uploaded_at IS NULL FROM public.attachments WHERE id = 'af300000-0000-0000-0000-000000000001')
    AS a_a_row_starts_unconfirmed_whatever_it_claims_correct,
  public.zz_attach_spec_try($q$UPDATE public.attachments SET uploaded_at = now(), size_bytes = 1
    WHERE id = 'af300000-0000-0000-0000-000000000001'$q$) = 'permission denied for table attachments'
    AS a_a_browser_cannot_update_a_row_correct;

-- ── (b) Storage admits only the object of an unconfirmed row of one's own ───
SELECT
  public.zz_attach_spec_try($q$INSERT INTO storage.objects (bucket_id, name, metadata)
    VALUES ('attachments', 'af000000-0000-0000-0000-000000000001/af300000-0000-0000-0000-0000000000ff', '{"size": 10}')$q$)
    = 'new row violates row-level security policy for table "objects"'
    AS b_an_object_with_no_row_is_refused_correct,
  public.zz_attach_spec_try($q$INSERT INTO storage.objects (bucket_id, name, metadata)
    VALUES ('attachments', 'af000000-0000-0000-0000-000000000002/af300000-0000-0000-0000-000000000006', '{"size": 10}')$q$)
    = 'new row violates row-level security policy for table "objects"'
    AS b_another_logins_unfinished_upload_cannot_be_filled_correct,
  public.zz_attach_spec_try($q$INSERT INTO storage.objects (bucket_id, name, metadata)
    VALUES ('attachments', 'af000000-0000-0000-0000-000000000002/af300000-0000-0000-0000-000000000001', '{"size": 10}')$q$)
    = 'new row violates row-level security policy for table "objects"'
    AS b_ones_own_row_under_another_folder_is_refused_correct;

-- ── (c) Confirming ──────────────────────────────────────────────────────────
SELECT
  public.zz_attach_spec_try($q$SELECT public.confirm_attachment('af300000-0000-0000-0000-000000000001')$q$) = 'attachment_file_missing'
    AS c_no_file_no_confirmation_correct;
SELECT
  public.zz_attach_spec_try($q$INSERT INTO storage.objects (bucket_id, name, metadata)
    VALUES ('attachments', 'af000000-0000-0000-0000-000000000001/af300000-0000-0000-0000-000000000001', '{"size": 2048}')$q$) = 'ok'
    AS c_the_owner_uploads_the_rows_object_correct;
SELECT
  public.zz_attach_spec_try($q$SELECT public.confirm_attachment('af300000-0000-0000-0000-000000000001')$q$) = 'ok'
    AS c_the_owner_confirms_correct;
SELECT
  (SELECT size_bytes = 2048 AND uploaded_at IS NOT NULL FROM public.attachments WHERE id = 'af300000-0000-0000-0000-000000000001')
    AS c_the_size_is_what_storage_recorded_correct,
  public.zz_attach_spec_try($q$SELECT public.confirm_attachment('af300000-0000-0000-0000-000000000001')$q$) = 'ok'
    AS c_confirming_twice_is_harmless_correct,
  (SELECT count(*) FROM storage.objects) = 1 AS c_the_owner_reads_only_their_own_object_correct;
RESET ROLE;
DELETE FROM storage.objects WHERE name = 'af000000-0000-0000-0000-000000000001/af300000-0000-0000-0000-000000000001';
SET ROLE authenticated;
SELECT
  public.zz_attach_spec_try($q$INSERT INTO storage.objects (bucket_id, name, metadata)
    VALUES ('attachments', 'af000000-0000-0000-0000-000000000001/af300000-0000-0000-0000-000000000001', '{"size": 9}')$q$)
    = 'new row violates row-level security policy for table "objects"'
    AS c_a_confirmed_row_takes_no_further_upload_correct;

-- ── (d) Another login's rows and objects ────────────────────────────────────
SELECT
  (SELECT count(*) FROM public.attachments) = 1 AS d_only_the_owners_rows_are_visible_correct,
  public.zz_attach_spec_count($q$DELETE FROM public.attachments WHERE id = 'af300000-0000-0000-0000-000000000003'$q$) = 0
    AS d_deleting_another_logins_row_touches_nothing_correct,
  public.zz_attach_spec_try($q$SELECT public.confirm_attachment('af300000-0000-0000-0000-000000000006')$q$) = 'attachment_not_found'
    AS d_another_logins_row_cannot_be_confirmed_correct;

-- ── (e) Whose transaction ───────────────────────────────────────────────────
SELECT
  public.zz_attach_spec_try($q$INSERT INTO public.attachments (user_id, transaction_id, file_name, mime_type, size_bytes)
    VALUES ('af000000-0000-0000-0000-000000000001', 'af200000-0000-0000-0000-000000000003', 'x.pdf', 'application/pdf', 10)$q$)
    = 'attachment_transaction_not_found'
    AS e_another_logins_transaction_is_refused_correct,
  public.zz_attach_spec_try($q$INSERT INTO public.attachments (user_id, transaction_id, file_name, mime_type, size_bytes)
    VALUES ('af000000-0000-0000-0000-000000000002', 'af200000-0000-0000-0000-000000000003', 'x.pdf', 'application/pdf', 10)$q$)
    = 'new row violates row-level security policy for table "attachments"'
    AS e_a_row_for_another_login_is_refused_correct;

-- ── (f) The CHECKs ──────────────────────────────────────────────────────────
SELECT
  public.zz_attach_spec_try($q$INSERT INTO public.attachments (user_id, transaction_id, file_name, mime_type, size_bytes)
    VALUES ('af000000-0000-0000-0000-000000000001', 'af200000-0000-0000-0000-000000000001', 'sheet.xlsx', 'application/vnd.ms-excel', 10)$q$)
    = 'attachments_mime_type_check'
    AS f_only_pictures_and_pdfs_correct,
  public.zz_attach_spec_try($q$INSERT INTO public.attachments (user_id, transaction_id, file_name, mime_type, size_bytes)
    VALUES ('af000000-0000-0000-0000-000000000001', 'af200000-0000-0000-0000-000000000001', 'big.pdf', 'application/pdf', 10485761)$q$)
    = 'attachments_size_bytes_check'
    AS f_ten_megabytes_a_file_correct,
  public.zz_attach_spec_try($q$INSERT INTO public.attachments (user_id, transaction_id, file_name, mime_type, size_bytes)
    VALUES ('af000000-0000-0000-0000-000000000001', 'af200000-0000-0000-0000-000000000001', '  ', 'application/pdf', 10)$q$)
    = 'attachments_file_name_check'
    AS f_a_file_has_a_name_correct;

-- ── (g) No plan: read and delete, never add ─────────────────────────────────
SELECT set_config('request.jwt.claims', '{"sub":"clerk_attach_none","role":"authenticated"}', false) IS NOT NULL AS as_no_plan;
SELECT
  (SELECT count(*) FROM public.attachments) = 1 AS g_a_lapsed_account_reads_its_rows_correct,
  (SELECT count(*) FROM storage.objects) = 1 AS g_a_lapsed_account_reads_its_objects_correct,
  public.zz_attach_spec_try($q$INSERT INTO public.attachments (id, user_id, transaction_id, file_name, mime_type, size_bytes)
    VALUES ('af300000-0000-0000-0000-000000000007', 'af000000-0000-0000-0000-000000000003', 'af200000-0000-0000-0000-000000000004', 'new.pdf', 'application/pdf', 10)$q$)
    = 'plan_required'
    AS g_a_lapsed_account_cannot_add_correct;
RESET ROLE;
INSERT INTO public.attachments (id, user_id, transaction_id, file_name, mime_type, size_bytes)
  VALUES ('af300000-0000-0000-0000-000000000007', :U_NONE, 'af200000-0000-0000-0000-000000000004', 'server-made.pdf', 'application/pdf', 10);
SET ROLE authenticated;
SELECT
  public.zz_attach_spec_try($q$INSERT INTO storage.objects (bucket_id, name, metadata)
    VALUES ('attachments', 'af000000-0000-0000-0000-000000000003/af300000-0000-0000-0000-000000000007', '{"size": 10}')$q$)
    = 'new row violates row-level security policy for table "objects"'
    AS g_a_lapsed_account_cannot_upload_correct,
  public.zz_attach_spec_count($q$DELETE FROM public.attachments WHERE id = 'af300000-0000-0000-0000-000000000004'$q$) = 1
    AS g_a_lapsed_account_can_delete_correct;

-- ── (h) Every deleted row leaves its object's name ──────────────────────────
SELECT set_config('request.jwt.claims', '{"sub":"clerk_attach_own","role":"authenticated"}', false) IS NOT NULL AS as_owner;
SELECT
  public.zz_attach_spec_try($q$INSERT INTO public.attachments (id, user_id, transaction_id, file_name, mime_type, size_bytes)
    VALUES ('af300000-0000-0000-0000-000000000008', 'af000000-0000-0000-0000-000000000001', 'af200000-0000-0000-0000-000000000002', 'with-its-row.jpg', 'image/jpeg', 10)$q$) = 'ok'
    AS h_seed_a_file_on_the_doomed_transaction_correct,
  public.zz_attach_spec_count($q$DELETE FROM public.attachments WHERE id = 'af300000-0000-0000-0000-000000000001'$q$) = 1
    AS h_the_owner_deletes_a_row_correct,
  public.zz_attach_spec_count($q$DELETE FROM public.transactions WHERE id = 'af200000-0000-0000-0000-000000000002'$q$) = 1
    AS h_the_owner_deletes_a_transaction_correct;
SELECT
  (SELECT count(*) FROM public.attachments) = 0 AS h_the_transactions_attachment_went_with_it_correct,
  public.zz_attach_spec_try($q$SELECT count(*) FROM public.attachment_removals$q$) = 'permission denied for table attachment_removals'
    AS j_a_browser_cannot_read_the_queue_correct;
SELECT
  public.zz_attach_spec_try($q$INSERT INTO public.attachments (id, user_id, transaction_id, file_name, mime_type, size_bytes)
    VALUES ('af300000-0000-0000-0000-000000000009', 'af000000-0000-0000-0000-000000000001', 'af200000-0000-0000-0000-000000000001', 'wiped.png', 'image/png', 10)$q$) = 'ok'
    AS h_seed_a_file_for_the_wipe_correct;
SELECT
  public.zz_attach_spec_try($q$SELECT public.wipe_user_financial_data('DELETE EVERYTHING')$q$) = 'ok'
    AS h_the_wipe_runs_correct;
SELECT (SELECT count(*) FROM public.attachments) = 0 AS h_the_wipe_took_the_attachments_correct;
RESET ROLE;
DELETE FROM public.users WHERE id = :U_GONE;
SELECT
  (SELECT count(*) FROM public.attachment_removals WHERE object_name IN (
     'af000000-0000-0000-0000-000000000001/af300000-0000-0000-0000-000000000001',
     'af000000-0000-0000-0000-000000000001/af300000-0000-0000-0000-000000000008',
     'af000000-0000-0000-0000-000000000001/af300000-0000-0000-0000-000000000009',
     'af000000-0000-0000-0000-000000000003/af300000-0000-0000-0000-000000000004',
     'af000000-0000-0000-0000-000000000004/af300000-0000-0000-0000-000000000005')) = 5
    AS h_hand_transaction_wipe_and_person_all_queue_correct;

-- ── (i) The allowance, and the limit on unfinished uploads ──────────────────
-- 102 confirmed files of 10 MB as the server: 4 MiB short of 1 GB.
SELECT set_config('request.jwt.claims', '', false) IS NOT NULL AS claim_cleared;
INSERT INTO public.transactions (id, user_id, account_id, description, amount, type, date) VALUES
  ('af200000-0000-0000-0000-000000000009', :U_OTHER, 'af100000-0000-0000-0000-000000000002', 'Full', -1.00, 'expense', public.ledger_today() - 5);
DO $$
BEGIN
  FOR i IN 1..102 LOOP
    INSERT INTO public.attachments (id, user_id, transaction_id, file_name, mime_type, size_bytes)
      VALUES (('af400000-0000-0000-0000-' || lpad(i::text, 12, '0'))::uuid, 'af000000-0000-0000-0000-000000000002',
              'af200000-0000-0000-0000-000000000009', 'bulk.pdf', 'application/pdf', 10485760);
    UPDATE public.attachments SET uploaded_at = now() WHERE id = ('af400000-0000-0000-0000-' || lpad(i::text, 12, '0'))::uuid;
  END LOOP;
END
$$;
SET ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"sub":"clerk_attach_other","role":"authenticated"}', false) IS NOT NULL AS as_other;
SELECT
  public.zz_attach_spec_try($q$INSERT INTO public.attachments (user_id, transaction_id, file_name, mime_type, size_bytes)
    VALUES ('af000000-0000-0000-0000-000000000002', 'af200000-0000-0000-0000-000000000009', 'five.pdf', 'application/pdf', 5242880)$q$)
    = 'attachment_allowance_full'
    AS i_a_file_past_the_allowance_is_refused_correct,
  public.zz_attach_spec_try($q$INSERT INTO public.attachments (id, user_id, transaction_id, file_name, mime_type, size_bytes)
    VALUES ('af300000-0000-0000-0000-00000000000a', 'af000000-0000-0000-0000-000000000002', 'af200000-0000-0000-0000-000000000009', 'small-claim.pdf', 'application/pdf', 10)$q$)
    = 'ok'
    AS i_a_file_that_fits_is_admitted_correct;
-- It claimed 10 bytes and uploaded 5 MB: the confirmation counts the real size.
SELECT
  public.zz_attach_spec_try($q$INSERT INTO storage.objects (bucket_id, name, metadata)
    VALUES ('attachments', 'af000000-0000-0000-0000-000000000002/af300000-0000-0000-0000-00000000000a', '{"size": 5242880}')$q$) = 'ok'
    AS i_the_larger_object_is_uploaded_correct;
SELECT
  public.zz_attach_spec_try($q$SELECT public.confirm_attachment('af300000-0000-0000-0000-00000000000a')$q$) = 'attachment_allowance_full'
    AS i_the_confirmation_counts_the_real_size_correct;
RESET ROLE;
DELETE FROM public.attachments WHERE user_id = :U_OTHER;
DO $$
BEGIN
  FOR i IN 1..20 LOOP
    INSERT INTO public.attachments (user_id, transaction_id, file_name, mime_type, size_bytes)
      VALUES ('af000000-0000-0000-0000-000000000002', 'af200000-0000-0000-0000-000000000009', 'unfinished.pdf', 'application/pdf', 10);
  END LOOP;
END
$$;
SET ROLE authenticated;
SELECT
  public.zz_attach_spec_try($q$INSERT INTO public.attachments (user_id, transaction_id, file_name, mime_type, size_bytes)
    VALUES ('af000000-0000-0000-0000-000000000002', 'af200000-0000-0000-0000-000000000009', 'one-more.pdf', 'application/pdf', 10)$q$)
    = 'attachment_uploads_unfinished'
    AS i_a_twenty_first_unfinished_upload_is_refused_correct;

-- ── Teardown ────────────────────────────────────────────────────────────────
RESET ROLE;
SELECT set_config('request.jwt.claims', '', false) IS NOT NULL AS claim_cleared;
REVOKE SELECT, INSERT, UPDATE, DELETE ON public.accounts, public.transactions, public.categories,
  public.budgets, public.goals, public.investments, public.custom_reports, public.suggestion_dismissals,
  public.forecast_adjustments, public.dashboard_layouts, public.widget_preferences, public.notifications
  FROM authenticated, service_role;
DROP FUNCTION public.zz_attach_spec_try(text);
DROP FUNCTION public.zz_attach_spec_count(text);
DELETE FROM public.transactions        WHERE user_id IN (:U_OWN, :U_OTHER, :U_NONE, :U_GONE);
DELETE FROM public.financial_audit_log WHERE user_id IN (:U_OWN, :U_OTHER, :U_NONE, :U_GONE);
DELETE FROM public.users WHERE clerk_id LIKE 'clerk_attach_%';
DELETE FROM storage.objects WHERE bucket_id = 'attachments';
DELETE FROM public.attachment_removals;
