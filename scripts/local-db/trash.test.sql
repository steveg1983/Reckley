-- The Trash, and undoing an import (20261204090000_trash_and_import_runs.sql).
--
-- Proves, against the real schema and as the role a browser arrives as, that:
--
--   (a) a delete by hand leaves the whole row and its splits in the Trash,
--       moves the balance, and keeps the attached file with the entry
--       instead of queueing it for removal;
--   (b) putting it back restores the row exactly (every column), its splits,
--       its attached file and the balance, and clears the entry;
--   (c) a fed row's tombstone is lifted when the row is put back;
--   (d) a transfer is linked again, and its other side given back its
--       transfer fields, when that side is still on its own; and is put back
--       unlinked when the other side has gone;
--   (e) a row that has come in again cannot be put back
--       (`restore_would_duplicate`), and nothing is changed by the attempt;
--   (f) `delete_transaction_for_good` leaves no entry;
--   (g) another login sees no entry and can restore none;
--   (h) emptying an entry by hand lets its attached file go to the removal
--       queue; the thirty-day purge takes only entries older than that, and
--       a browser cannot call it;
--   (i) an importer's rows name their import; a foreign or undone import is
--       refused; undoing removes the chosen rows into the Trash, marked with
--       the import, and refuses a row that did not come from it;
--   (j) an account with no plan can empty its Trash and cannot restore;
--   (k) the wipe takes the Trash and the imports with the accounts.
--
-- The checks run under `SET ROLE authenticated`: a superuser is exempt from
-- row security and the plan guard.
\set ON_ERROR_STOP on
\timing off

\set U_OWN   '''b7000000-0000-0000-0000-000000000001'''
\set U_OTHER '''b7000000-0000-0000-0000-000000000002'''
\set U_NONE  '''b7000000-0000-0000-0000-000000000003'''

-- ── Teardown ────────────────────────────────────────────────────────────────
RESET ROLE;
SELECT set_config('request.jwt.claims', '', false) IS NOT NULL AS claim_cleared;
DELETE FROM public.transactions        WHERE user_id IN (:U_OWN, :U_OTHER, :U_NONE);
DELETE FROM public.financial_audit_log WHERE user_id IN (:U_OWN, :U_OTHER, :U_NONE);
DELETE FROM public.users WHERE clerk_id LIKE 'clerk_trash_%';
DELETE FROM storage.objects WHERE bucket_id = 'attachments';
DELETE FROM public.attachment_removals;

INSERT INTO public.users (id, clerk_id, email) VALUES
  (:U_OWN,   'clerk_trash_own',   'trash-own@example.test'),
  (:U_OTHER, 'clerk_trash_other', 'trash-other@example.test'),
  (:U_NONE,  'clerk_trash_none',  'trash-none@example.test');

INSERT INTO public.accounts (id, user_id, name, type, balance, initial_balance) VALUES
  ('b7100000-0000-0000-0000-000000000001', :U_OWN,   'Current', 'checking', -61.00, 0),
  ('b7100000-0000-0000-0000-000000000002', :U_OWN,   'Savings', 'savings',   50.00, 0),
  ('b7100000-0000-0000-0000-000000000003', :U_OTHER, 'Current', 'checking', -5.00, 0),
  ('b7100000-0000-0000-0000-000000000004', :U_NONE,  'Current', 'checking', 0, 0);

-- A split row with a file, a fed row, a transfer pair, and a plain row.
INSERT INTO public.transactions (id, user_id, account_id, description, amount, type, date, is_split, is_cleared, notes) VALUES
  ('b7200000-0000-0000-0000-000000000001', :U_OWN, 'b7100000-0000-0000-0000-000000000001', 'Supermarket', -10.00, 'expense', public.ledger_today() - 9, true, true, 'kept'),
  ('b7200000-0000-0000-0000-000000000004', :U_OWN, 'b7100000-0000-0000-0000-000000000001', 'Plain', -1.00, 'expense', public.ledger_today() - 6, false, false, NULL);
INSERT INTO public.transaction_splits (id, transaction_id, user_id, category, amount, memo, sort_order) VALUES
  ('b7300000-0000-0000-0000-000000000001', 'b7200000-0000-0000-0000-000000000001', :U_OWN, 'food', -6.00, 'food', 0),
  ('b7300000-0000-0000-0000-000000000002', 'b7200000-0000-0000-0000-000000000001', :U_OWN, 'home', -4.00, NULL, 1);
INSERT INTO public.transactions (id, user_id, account_id, description, amount, type, date, external_transaction_id) VALUES
  ('b7200000-0000-0000-0000-000000000002', :U_OWN, 'b7100000-0000-0000-0000-000000000001', 'Fed row', 0.00, 'expense', public.ledger_today() - 8, 'bank-id-1');
INSERT INTO public.transactions (id, user_id, account_id, description, amount, type, date, transfer_account_id) VALUES
  ('b7200000-0000-0000-0000-000000000005', :U_OWN, 'b7100000-0000-0000-0000-000000000001', 'To savings',   -50.00, 'transfer', public.ledger_today() - 7, 'b7100000-0000-0000-0000-000000000002'),
  ('b7200000-0000-0000-0000-000000000006', :U_OWN, 'b7100000-0000-0000-0000-000000000002', 'From current',  50.00, 'transfer', public.ledger_today() - 7, 'b7100000-0000-0000-0000-000000000001');
UPDATE public.transactions SET linked_transfer_id = 'b7200000-0000-0000-0000-000000000006' WHERE id = 'b7200000-0000-0000-0000-000000000005';
UPDATE public.transactions SET linked_transfer_id = 'b7200000-0000-0000-0000-000000000005' WHERE id = 'b7200000-0000-0000-0000-000000000006';
INSERT INTO public.transactions (id, user_id, account_id, description, amount, type, date) VALUES
  ('b7200000-0000-0000-0000-000000000007', :U_OTHER, 'b7100000-0000-0000-0000-000000000003', 'Theirs', -5.00, 'expense', public.ledger_today() - 5),
  ('b7200000-0000-0000-0000-000000000008', :U_NONE,  'b7100000-0000-0000-0000-000000000004', 'Lapsed', 0.00, 'expense', public.ledger_today() - 5);

INSERT INTO public.attachments (id, user_id, transaction_id, file_name, mime_type, size_bytes) VALUES
  ('b7400000-0000-0000-0000-000000000001', :U_OWN, 'b7200000-0000-0000-0000-000000000001', 'receipt.pdf', 'application/pdf', 100);
UPDATE public.attachments SET uploaded_at = now() WHERE id = 'b7400000-0000-0000-0000-000000000001';

-- What the split row looked like, for the exactness check in (b).
CREATE TEMP TABLE zz_trash_before AS
  SELECT to_jsonb(t) AS row_data FROM public.transactions t WHERE t.id = 'b7200000-0000-0000-0000-000000000001';
GRANT SELECT ON zz_trash_before TO authenticated;

CREATE OR REPLACE FUNCTION public.zz_trash_spec_try(p_sql text) RETURNS text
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
GRANT EXECUTE ON FUNCTION public.zz_trash_spec_try(text) TO authenticated, service_role;

GRANT USAGE ON SCHEMA public TO authenticated, service_role;
-- The wipe deletes past prices (20261227120000), and plan-read-only.test.sql,
-- which runs before this file, takes back the grant its migration made.
GRANT SELECT, INSERT, UPDATE, DELETE ON public.investment_prices TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.accounts, public.transactions, public.transaction_splits,
  public.categories, public.budgets, public.goals, public.investments, public.custom_reports,
  public.suggestion_dismissals, public.forecast_adjustments, public.dashboard_layouts,
  public.widget_preferences, public.notifications, public.deleted_feed_transactions
  TO authenticated, service_role;
-- In production only the server calls the importer (api/data/import-transactions).
-- It is SECURITY INVOKER, so letting this file's browser role call it proves
-- the import's own rules under row security too. Taken back at the end.
GRANT EXECUTE ON FUNCTION public.import_transactions_atomic(uuid, uuid, jsonb) TO authenticated;

SET ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"sub":"clerk_trash_own","role":"authenticated"}', false) IS NOT NULL AS as_owner;

-- ── (a) A delete by hand ────────────────────────────────────────────────────
SELECT public.zz_trash_spec_try($q$SELECT public.delete_transaction_atomic('b7200000-0000-0000-0000-000000000001', 'b7000000-0000-0000-0000-000000000001')$q$) = 'ok'
  AS a_the_owner_deletes_a_split_row_correct;
SELECT
  (SELECT count(*) FROM public.transactions WHERE id = 'b7200000-0000-0000-0000-000000000001') = 0 AS a_the_row_has_left_the_ledger_correct,
  (SELECT count(*) FROM public.transaction_splits WHERE transaction_id = 'b7200000-0000-0000-0000-000000000001') = 0 AS a_its_splits_went_with_it_correct,
  (SELECT row_data = (SELECT row_data FROM zz_trash_before) AND jsonb_array_length(splits) = 2
     FROM public.deleted_transactions WHERE id = 'b7200000-0000-0000-0000-000000000001')
    AS a_the_trash_holds_the_whole_row_and_both_splits_correct,
  (SELECT balance FROM public.accounts WHERE id = 'b7100000-0000-0000-0000-000000000001') = -51.00 AS a_the_balance_moved_correct,
  (SELECT transaction_id IS NULL AND trashed_transaction_id = 'b7200000-0000-0000-0000-000000000001'
     FROM public.attachments WHERE id = 'b7400000-0000-0000-0000-000000000001')
    AS a_its_file_waits_with_the_entry_correct;
RESET ROLE;
SELECT (SELECT count(*) FROM public.attachment_removals) = 0 AS a_no_file_was_queued_for_removal_correct;
SET ROLE authenticated;

-- ── (b) Putting it back ─────────────────────────────────────────────────────
SELECT public.zz_trash_spec_try($q$SELECT public.restore_deleted_transaction('b7200000-0000-0000-0000-000000000001', 'b7000000-0000-0000-0000-000000000001')$q$) = 'ok'
  AS b_the_owner_puts_it_back_correct;
SELECT
  (SELECT to_jsonb(t) FROM public.transactions t WHERE t.id = 'b7200000-0000-0000-0000-000000000001') = (SELECT row_data FROM zz_trash_before)
    AS b_every_column_is_as_it_was_correct,
  (SELECT string_agg(s.id::text || ':' || s.amount::text || ':' || COALESCE(s.memo, '-'), ',' ORDER BY s.sort_order)
     FROM public.transaction_splits s WHERE s.transaction_id = 'b7200000-0000-0000-0000-000000000001')
    = 'b7300000-0000-0000-0000-000000000001:-6.00:food,b7300000-0000-0000-0000-000000000002:-4.00:-'
    AS b_its_splits_are_back_under_their_own_ids_correct,
  (SELECT balance FROM public.accounts WHERE id = 'b7100000-0000-0000-0000-000000000001') = -61.00 AS b_the_balance_is_back_correct,
  (SELECT transaction_id = 'b7200000-0000-0000-0000-000000000001' AND trashed_transaction_id IS NULL
     FROM public.attachments WHERE id = 'b7400000-0000-0000-0000-000000000001')
    AS b_its_file_is_back_on_it_correct,
  (SELECT count(*) FROM public.deleted_transactions) = 0 AS b_the_entry_is_cleared_correct,
  public.zz_trash_spec_try($q$SELECT public.restore_deleted_transaction('b7200000-0000-0000-0000-000000000001', 'b7000000-0000-0000-0000-000000000001')$q$) = 'trash_entry_not_found'
    AS b_it_cannot_be_put_back_twice_correct;

-- ── (c) A fed row's tombstone ───────────────────────────────────────────────
SELECT public.zz_trash_spec_try($q$SELECT public.delete_transaction_atomic('b7200000-0000-0000-0000-000000000002', 'b7000000-0000-0000-0000-000000000001')$q$) = 'ok'
  AS c_the_owner_deletes_a_fed_row_correct;
SELECT (SELECT count(*) FROM public.deleted_feed_transactions WHERE external_transaction_id = 'bank-id-1') = 1 AS c_the_feed_is_told_it_was_deleted_correct;
SELECT public.zz_trash_spec_try($q$SELECT public.restore_deleted_transaction('b7200000-0000-0000-0000-000000000002', 'b7000000-0000-0000-0000-000000000001')$q$) = 'ok'
  AS c_the_owner_puts_the_fed_row_back_correct;
SELECT
  (SELECT count(*) FROM public.deleted_feed_transactions WHERE external_transaction_id = 'bank-id-1') = 0 AS c_the_tombstone_is_lifted_correct,
  (SELECT external_transaction_id FROM public.transactions WHERE id = 'b7200000-0000-0000-0000-000000000002') = 'bank-id-1' AS c_it_keeps_the_banks_id_correct;

-- ── (d) A transfer ──────────────────────────────────────────────────────────
SELECT public.zz_trash_spec_try($q$SELECT public.delete_transaction_atomic('b7200000-0000-0000-0000-000000000005', 'b7000000-0000-0000-0000-000000000001')$q$) = 'ok'
  AS d_the_owner_deletes_one_side_correct;
-- The app then re-files the side left behind as an ordinary row.
UPDATE public.transactions SET type = 'income', category = NULL, transfer_account_id = NULL, needs_review = true
  WHERE id = 'b7200000-0000-0000-0000-000000000006';
SELECT (SELECT linked_transfer_id IS NULL AND type = 'income' FROM public.transactions WHERE id = 'b7200000-0000-0000-0000-000000000006')
  AS d_the_other_side_is_left_on_its_own_correct;
SELECT public.zz_trash_spec_try($q$SELECT public.restore_deleted_transaction('b7200000-0000-0000-0000-000000000005', 'b7000000-0000-0000-0000-000000000001')$q$) = 'ok'
  AS d_the_owner_puts_the_side_back_correct;
SELECT
  (SELECT linked_transfer_id FROM public.transactions WHERE id = 'b7200000-0000-0000-0000-000000000005') = 'b7200000-0000-0000-0000-000000000006'
    AS d_it_points_at_the_other_side_again_correct,
  (SELECT linked_transfer_id = 'b7200000-0000-0000-0000-000000000005' AND type = 'transfer'
          AND transfer_account_id = 'b7100000-0000-0000-0000-000000000001'
     FROM public.transactions WHERE id = 'b7200000-0000-0000-0000-000000000006')
    AS d_the_other_side_is_a_linked_transfer_again_correct;
-- Both sides deleted, then only one put back: it comes back unlinked.
SELECT public.zz_trash_spec_try($q$SELECT public.delete_transaction_atomic('b7200000-0000-0000-0000-000000000005', 'b7000000-0000-0000-0000-000000000001')$q$) = 'ok' AS d_one_side_goes_again_correct;
-- As the app does between the two deletes: the side left behind is re-filed
-- as an ordinary row, and only then deleted.
UPDATE public.transactions SET type = 'income', category = NULL, transfer_account_id = NULL, needs_review = true
  WHERE id = 'b7200000-0000-0000-0000-000000000006';
SELECT public.zz_trash_spec_try($q$SELECT public.delete_transaction_atomic('b7200000-0000-0000-0000-000000000006', 'b7000000-0000-0000-0000-000000000001')$q$) = 'ok' AS d_then_the_other_correct;
SELECT public.zz_trash_spec_try($q$SELECT public.restore_deleted_transaction('b7200000-0000-0000-0000-000000000005', 'b7000000-0000-0000-0000-000000000001')$q$) = 'ok' AS d_one_side_alone_is_put_back_correct;
SELECT (SELECT linked_transfer_id IS NULL AND type = 'transfer' FROM public.transactions WHERE id = 'b7200000-0000-0000-0000-000000000005')
  AS d_with_no_other_side_it_comes_back_unlinked_correct;
SELECT public.zz_trash_spec_try($q$SELECT public.restore_deleted_transaction('b7200000-0000-0000-0000-000000000006', 'b7000000-0000-0000-0000-000000000001')$q$) = 'ok' AS d_then_the_second_side_correct;
SELECT
  (SELECT linked_transfer_id IS NOT DISTINCT FROM 'b7200000-0000-0000-0000-000000000005'::uuid AND type = 'transfer'
          AND transfer_account_id IS NOT DISTINCT FROM 'b7100000-0000-0000-0000-000000000001'::uuid
     FROM public.transactions WHERE id = 'b7200000-0000-0000-0000-000000000006')
    AS d_and_the_pair_is_whole_again_correct,
  (SELECT linked_transfer_id IS NOT DISTINCT FROM 'b7200000-0000-0000-0000-000000000006'::uuid
     FROM public.transactions WHERE id = 'b7200000-0000-0000-0000-000000000005')
    AS d_from_both_sides_correct,
  (SELECT balance FROM public.accounts WHERE id = 'b7100000-0000-0000-0000-000000000002') = 50.00 AS d_both_balances_are_as_they_began_correct;

-- ── (f) Taking a row back leaves no entry ───────────────────────────────────
SELECT public.zz_trash_spec_try($q$SELECT public.delete_transaction_for_good('b7200000-0000-0000-0000-000000000004', 'b7000000-0000-0000-0000-000000000001')$q$) = 'ok'
  AS f_a_row_is_taken_back_correct;
SELECT
  (SELECT count(*) FROM public.deleted_transactions) = 0 AS f_and_no_entry_is_left_correct,
  (SELECT balance FROM public.accounts WHERE id = 'b7100000-0000-0000-0000-000000000001') = -60.00 AS f_the_balance_still_moved_correct;

-- ── (i) An import, as one thing ─────────────────────────────────────────────
SELECT public.zz_trash_spec_try($q$INSERT INTO public.import_runs (id, user_id, account_id, kind, file_name)
  VALUES ('b7500000-0000-0000-0000-000000000001', 'b7000000-0000-0000-0000-000000000001', 'b7100000-0000-0000-0000-000000000001', 'csv', 'november.csv')$q$) = 'ok'
  AS i_the_owner_records_an_import_correct;
SELECT public.zz_trash_spec_try($q$SELECT public.import_transactions_atomic('b7000000-0000-0000-0000-000000000001', 'b7100000-0000-0000-0000-000000000001', jsonb_build_array(
    jsonb_build_object('description', 'Row one',   'amount', -2.00, 'type', 'expense', 'date', (public.ledger_today() - 3)::text, 'import_source', 'file-import', 'import_source_id', 'post:r1:0', 'import_run_id', 'b7500000-0000-0000-0000-000000000001'),
    jsonb_build_object('description', 'Row two',   'amount', -3.00, 'type', 'expense', 'date', (public.ledger_today() - 3)::text, 'import_source', 'file-import', 'import_source_id', 'post:r1:1', 'import_run_id', 'b7500000-0000-0000-0000-000000000001'),
    jsonb_build_object('description', 'Row three', 'amount', -4.00, 'type', 'expense', 'date', (public.ledger_today() - 3)::text, 'import_source', 'file-import', 'import_source_id', 'post:r1:2', 'import_run_id', 'b7500000-0000-0000-0000-000000000001')))$q$) = 'ok'
  AS i_the_importer_brings_three_rows_correct;
SELECT
  (SELECT count(*) FROM public.transactions WHERE import_run_id = 'b7500000-0000-0000-0000-000000000001') = 3 AS i_each_row_names_its_import_correct,
  public.zz_trash_spec_try($q$SELECT public.import_transactions_atomic('b7000000-0000-0000-0000-000000000001', 'b7100000-0000-0000-0000-000000000002', jsonb_build_array(
    jsonb_build_object('description', 'Wrong account', 'amount', -1.00, 'type', 'expense', 'date', (public.ledger_today() - 3)::text, 'import_run_id', 'b7500000-0000-0000-0000-000000000001')))$q$) = 'import_run_not_found'
    AS i_an_import_into_another_account_is_refused_correct,
  public.zz_trash_spec_try($q$SELECT public.undo_import_run('b7500000-0000-0000-0000-000000000001', 'b7000000-0000-0000-0000-000000000001', ARRAY['b7200000-0000-0000-0000-000000000001']::uuid[])$q$) = 'import_row_not_in_run'
    AS i_a_row_from_elsewhere_cannot_be_undone_with_it_correct;
-- Two of the three are chosen.
SELECT public.zz_trash_spec_try($q$SELECT public.undo_import_run('b7500000-0000-0000-0000-000000000001', 'b7000000-0000-0000-0000-000000000001',
    ARRAY(SELECT id FROM public.transactions WHERE import_run_id = 'b7500000-0000-0000-0000-000000000001' AND description IN ('Row one', 'Row two')))$q$) = 'ok'
  AS i_the_owner_undoes_two_of_the_three_correct;
SELECT
  (SELECT count(*) FROM public.transactions WHERE import_run_id = 'b7500000-0000-0000-0000-000000000001') = 1 AS i_the_row_not_chosen_stays_correct,
  (SELECT count(*) FROM public.deleted_transactions WHERE import_run_id = 'b7500000-0000-0000-0000-000000000001') = 2 AS i_the_two_are_in_the_trash_marked_with_the_import_correct,
  (SELECT undone_at IS NOT NULL FROM public.import_runs WHERE id = 'b7500000-0000-0000-0000-000000000001') AS i_the_import_is_marked_undone_correct,
  (SELECT balance FROM public.accounts WHERE id = 'b7100000-0000-0000-0000-000000000001') = -64.00 AS i_the_balance_keeps_only_the_row_that_stayed_correct,
  public.zz_trash_spec_try($q$SELECT public.import_transactions_atomic('b7000000-0000-0000-0000-000000000001', 'b7100000-0000-0000-0000-000000000001', jsonb_build_array(
    jsonb_build_object('description', 'Late', 'amount', -1.00, 'type', 'expense', 'date', (public.ledger_today() - 3)::text, 'import_run_id', 'b7500000-0000-0000-0000-000000000001')))$q$) = 'import_run_not_found'
    AS i_an_undone_import_takes_no_more_rows_correct;

-- ── (e) A row that has come in again ────────────────────────────────────────
SELECT public.zz_trash_spec_try($q$SELECT public.import_transactions_atomic('b7000000-0000-0000-0000-000000000001', 'b7100000-0000-0000-0000-000000000001', jsonb_build_array(
    jsonb_build_object('description', 'Row one', 'amount', -2.00, 'type', 'expense', 'date', (public.ledger_today() - 3)::text, 'import_source', 'file-import', 'import_source_id', 'post:r1:0')))$q$) = 'ok'
  AS e_the_same_source_row_is_imported_again_correct;
SELECT public.zz_trash_spec_try($q$SELECT public.restore_deleted_transaction((SELECT id FROM public.deleted_transactions WHERE row_data->>'description' = 'Row one'), 'b7000000-0000-0000-0000-000000000001')$q$) = 'restore_would_duplicate'
  AS e_putting_the_first_copy_back_is_refused_correct;
SELECT
  (SELECT count(*) FROM public.deleted_transactions WHERE row_data->>'description' = 'Row one') = 1 AS e_its_entry_is_still_in_the_trash_correct,
  (SELECT balance FROM public.accounts WHERE id = 'b7100000-0000-0000-0000-000000000001') = -66.00 AS e_and_the_balance_counts_it_once_correct;
-- The other undone row goes back, naming its import again.
SELECT public.zz_trash_spec_try($q$SELECT public.restore_deleted_transaction((SELECT id FROM public.deleted_transactions WHERE row_data->>'description' = 'Row two'), 'b7000000-0000-0000-0000-000000000001')$q$) = 'ok'
  AS e_the_undo_is_itself_undone_for_one_row_correct;
SELECT (SELECT count(*) FROM public.transactions WHERE import_run_id = 'b7500000-0000-0000-0000-000000000001') = 2 AS e_and_it_names_its_import_again_correct;

-- ── (g) Another login ───────────────────────────────────────────────────────
SELECT set_config('request.jwt.claims', '{"sub":"clerk_trash_other","role":"authenticated"}', false) IS NOT NULL AS as_other;
SELECT
  (SELECT count(*) FROM public.deleted_transactions) = 0 AS g_another_login_sees_no_entry_correct,
  (SELECT count(*) FROM public.import_runs) = 0 AS g_and_no_import_correct,
  public.zz_trash_spec_try($q$SELECT public.restore_deleted_transaction((SELECT id FROM public.deleted_transactions LIMIT 1), 'b7000000-0000-0000-0000-000000000002')$q$) = 'trash_entry_not_found'
    AS g_and_can_restore_none_correct,
  public.zz_trash_spec_try($q$SELECT public.purge_expired_trash()$q$) = 'permission denied for function purge_expired_trash'
    AS h_a_browser_cannot_run_the_purge_correct;

-- ── (h) Emptying by hand, and thirty days ───────────────────────────────────
SELECT set_config('request.jwt.claims', '{"sub":"clerk_trash_own","role":"authenticated"}', false) IS NOT NULL AS as_owner;
SELECT public.zz_trash_spec_try($q$SELECT public.delete_transaction_atomic('b7200000-0000-0000-0000-000000000001', 'b7000000-0000-0000-0000-000000000001')$q$) = 'ok'
  AS h_the_row_with_a_file_is_deleted_again_correct;
SELECT public.zz_trash_spec_try($q$DELETE FROM public.deleted_transactions WHERE id = 'b7200000-0000-0000-0000-000000000001'$q$) = 'ok'
  AS h_the_owner_empties_that_entry_correct;
SELECT (SELECT count(*) FROM public.attachments WHERE id = 'b7400000-0000-0000-0000-000000000001') = 0 AS h_its_file_row_went_with_it_correct;
RESET ROLE;
SELECT (SELECT count(*) FROM public.attachment_removals
         WHERE object_name = 'b7000000-0000-0000-0000-000000000001/b7400000-0000-0000-0000-000000000001') = 1
  AS h_and_the_file_is_queued_for_removal_correct;
-- One entry made 31 days old, one left fresh.
SELECT set_config('request.jwt.claims', '', false) IS NOT NULL AS claim_cleared;
UPDATE public.deleted_transactions SET deleted_at = now() - interval '31 days' WHERE row_data->>'description' = 'Row one';
INSERT INTO public.deleted_transactions (id, user_id, account_id, row_data)
  VALUES ('b7200000-0000-0000-0000-0000000000aa', :U_OWN, 'b7100000-0000-0000-0000-000000000001', '{"description":"Fresh"}');
UPDATE public.deleted_transactions SET deleted_at = now() - interval '29 days' WHERE id = 'b7200000-0000-0000-0000-0000000000aa';
SELECT public.purge_expired_trash() = 1 AS h_the_purge_takes_only_the_entry_past_thirty_days_correct;
SELECT (SELECT count(*) FROM public.deleted_transactions WHERE id = 'b7200000-0000-0000-0000-0000000000aa') = 1 AS h_twenty_nine_days_is_kept_correct;

-- ── (j) No plan: empty, never restore ───────────────────────────────────────
INSERT INTO public.deleted_transactions (id, user_id, account_id, row_data)
  SELECT t.id, t.user_id, t.account_id, to_jsonb(t) FROM public.transactions t WHERE t.id = 'b7200000-0000-0000-0000-000000000008';
DELETE FROM public.transactions WHERE id = 'b7200000-0000-0000-0000-000000000008';
INSERT INTO public.deleted_transactions (id, user_id, account_id, row_data)
  VALUES ('b7200000-0000-0000-0000-0000000000bb', :U_NONE, 'b7100000-0000-0000-0000-000000000004', '{"description":"Other"}');
DELETE FROM public.subscriptions WHERE user_id = :U_NONE;
SET ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"sub":"clerk_trash_none","role":"authenticated"}', false) IS NOT NULL AS as_no_plan;
SELECT
  public.zz_trash_spec_try($q$SELECT public.restore_deleted_transaction('b7200000-0000-0000-0000-000000000008', 'b7000000-0000-0000-0000-000000000003')$q$) = 'plan_required'
    AS j_a_lapsed_account_cannot_restore_correct,
  public.zz_trash_spec_try($q$DELETE FROM public.deleted_transactions WHERE id = 'b7200000-0000-0000-0000-0000000000bb'$q$) = 'ok'
    AS j_but_it_can_empty_an_entry_correct;
SELECT (SELECT count(*) FROM public.deleted_transactions) = 1 AS j_the_refused_entry_is_still_there_correct;

-- ── (k) The wipe ────────────────────────────────────────────────────────────
SELECT set_config('request.jwt.claims', '{"sub":"clerk_trash_own","role":"authenticated"}', false) IS NOT NULL AS as_owner;
SELECT public.zz_trash_spec_try($q$SELECT public.wipe_user_financial_data('DELETE EVERYTHING')$q$) = 'ok' AS k_the_wipe_runs_correct;
SELECT
  (SELECT count(*) FROM public.deleted_transactions) = 0 AS k_the_trash_went_with_the_accounts_correct,
  (SELECT count(*) FROM public.import_runs) = 0 AS k_and_so_did_the_imports_correct;

-- ── (l) A restored ledger names no import ───────────────────────────────────
-- The wipe above left this login empty, which is what a restore needs. A
-- backup's copy of a transaction still names the import it came in with.
SELECT public.zz_trash_spec_try($q$SELECT public.restore_user_chunk('accounts', jsonb_build_array(jsonb_build_object(
    'id', 'b7100000-0000-0000-0000-0000000000c1', 'name', 'Restored', 'type', 'checking', 'balance', -2.00, 'initial_balance', 0)),
    'b7000000-0000-0000-0000-000000000001')$q$) = 'ok' AS l_an_account_restores_correct;
SELECT public.zz_trash_spec_try($q$SELECT public.restore_user_chunk('transactions', jsonb_build_array(jsonb_build_object(
    'id', 'b7200000-0000-0000-0000-0000000000c1', 'account_id', 'b7100000-0000-0000-0000-0000000000c1',
    'description', 'Came from an import', 'amount', -2.00, 'type', 'expense', 'date', (public.ledger_today() - 4)::text,
    'import_run_id', 'b7500000-0000-0000-0000-000000000001')),
    'b7000000-0000-0000-0000-000000000001')$q$) = 'ok' AS l_a_row_that_named_an_import_restores_correct;
SELECT (SELECT import_run_id IS NULL FROM public.transactions WHERE id = 'b7200000-0000-0000-0000-0000000000c1')
  AS l_and_names_no_import_correct;

-- ── Teardown ────────────────────────────────────────────────────────────────
RESET ROLE;
SELECT set_config('request.jwt.claims', '', false) IS NOT NULL AS claim_cleared;
REVOKE SELECT, INSERT, UPDATE, DELETE ON public.accounts, public.transactions, public.transaction_splits,
  public.categories, public.budgets, public.goals, public.investments, public.custom_reports,
  public.suggestion_dismissals, public.forecast_adjustments, public.dashboard_layouts,
  public.widget_preferences, public.notifications, public.deleted_feed_transactions
  FROM authenticated, service_role;
REVOKE EXECUTE ON FUNCTION public.import_transactions_atomic(uuid, uuid, jsonb) FROM authenticated;
DROP FUNCTION public.zz_trash_spec_try(text);
DROP TABLE zz_trash_before;
DELETE FROM public.transactions        WHERE user_id IN (:U_OWN, :U_OTHER, :U_NONE);
DELETE FROM public.financial_audit_log WHERE user_id IN (:U_OWN, :U_OTHER, :U_NONE);
DELETE FROM public.users WHERE clerk_id LIKE 'clerk_trash_%';
DELETE FROM storage.objects WHERE bucket_id = 'attachments';
DELETE FROM public.attachment_removals;
