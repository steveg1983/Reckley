-- Changing an opening balance moves the balance
-- (20270101200000_opening_balance_moves_the_balance.sql).
--
-- As the role a browser arrives as: both figures move together and the account
-- still adds up; the change is audited; another login's account is out of
-- reach, named with an owner or without; an account with no plan is refused.
\set ON_ERROR_STOP on
\timing off
\set U_OWN   '''ab700000-0000-0000-0000-000000000001'''
\set U_OTHER '''ab700000-0000-0000-0000-000000000002'''
\set U_NONE  '''ab700000-0000-0000-0000-000000000003'''
\set A_OWN   '''ab710000-0000-0000-0000-000000000001'''
\set A_OTHER '''ab710000-0000-0000-0000-000000000002'''
\set A_NONE  '''ab710000-0000-0000-0000-000000000003'''

RESET ROLE;
SELECT set_config('request.jwt.claims', '', false) IS NOT NULL AS claim_cleared;
DELETE FROM public.transactions        WHERE user_id IN (:U_OWN, :U_OTHER, :U_NONE);
DELETE FROM public.financial_audit_log WHERE user_id IN (:U_OWN, :U_OTHER, :U_NONE);
DELETE FROM public.users WHERE clerk_id LIKE 'clerk_opening_%';
INSERT INTO public.users (id, clerk_id, email) VALUES
  (:U_OWN,   'clerk_opening_own',   'opening-own@example.test'),
  (:U_OTHER, 'clerk_opening_other', 'opening-other@example.test'),
  (:U_NONE,  'clerk_opening_none',  'opening-none@example.test');
DELETE FROM public.subscriptions WHERE user_id = :U_NONE;
INSERT INTO public.accounts (id, user_id, name, type, balance, initial_balance) VALUES
  (:A_OWN,   :U_OWN,   'Current', 'checking', 75, 100),
  (:A_OTHER, :U_OTHER, 'Current', 'checking', 10, 10),
  (:A_NONE,  :U_NONE,  'Current', 'checking', 10, 10);
INSERT INTO public.transactions (user_id, account_id, description, amount, type, date)
  VALUES (:U_OWN, :A_OWN, 'Shop', -25, 'expense', DATE '2026-01-05');
-- Whatever that insert did to the balance, start from one that adds up.
UPDATE public.accounts SET balance = 75, initial_balance = 100 WHERE id = :A_OWN;
DELETE FROM public.financial_audit_log WHERE user_id = :U_OWN;

-- What Supabase grants and this harness does not; taken back at the end.
GRANT USAGE ON SCHEMA public TO authenticated;
GRANT SELECT, UPDATE ON public.accounts TO authenticated;
GRANT SELECT, INSERT ON public.financial_audit_log TO authenticated;

SELECT set_config('request.jwt.claims', '{"sub":"clerk_opening_own"}', false) IS NOT NULL AS claimed;
SET ROLE authenticated;
SELECT (r.balance, r.initial_balance) IS NOT DISTINCT FROM (-25.00::numeric, 0::numeric) AS both_moved_correct
  FROM public.set_opening_balance(:A_OWN, 0, :U_OWN) r;
SELECT (r.balance, r.initial_balance) IS NOT DISTINCT FROM (-65.50::numeric, -40.50::numeric) AS below_zero_correct
  FROM public.set_opening_balance(:A_OWN, -40.50) r;
SELECT (r.balance, r.initial_balance) IS NOT DISTINCT FROM (-65.50::numeric, -40.50::numeric) AS same_again_correct
  FROM public.set_opening_balance(:A_OWN, -40.50) r;

DO $$
DECLARE v_owner uuid;
BEGIN
  FOREACH v_owner IN ARRAY ARRAY[NULL, 'ab700000-0000-0000-0000-000000000002']::uuid[] LOOP
    BEGIN
      PERFORM public.set_opening_balance('ab710000-0000-0000-0000-000000000002', 999, v_owner);
      RAISE EXCEPTION 'reached another login''s account';
    EXCEPTION WHEN no_data_found THEN NULL;
    END;
  END LOOP;
END $$;
RESET ROLE;
SELECT balance = 10 AND initial_balance = 10 AS other_login_untouched FROM public.accounts WHERE id = :A_OTHER;
SELECT count(*) >= 2 AS audit_present FROM public.financial_audit_log
 WHERE user_id = :U_OWN AND entity = 'account' AND before_data->>'balance' IS DISTINCT FROM after_data->>'balance';

SELECT set_config('request.jwt.claims', '{"sub":"clerk_opening_none"}', false) IS NOT NULL AS claimed;
SET ROLE authenticated;
DO $$
BEGIN
  PERFORM public.set_opening_balance('ab710000-0000-0000-0000-000000000003', 999);
  RAISE EXCEPTION 'an account with no plan changed its balance';
EXCEPTION WHEN OTHERS THEN
  IF SQLERRM NOT LIKE '%plan_required%' THEN RAISE; END IF;
END $$;
RESET ROLE;
SELECT balance = 10 AS no_plan_untouched FROM public.accounts WHERE id = :A_NONE;
SELECT NOT has_function_privilege('anon', 'public.set_opening_balance(uuid, numeric, uuid)', 'EXECUTE') AS anon_refused_correct;
REVOKE SELECT, INSERT ON public.financial_audit_log FROM authenticated;
REVOKE SELECT, UPDATE ON public.accounts FROM authenticated;
REVOKE USAGE ON SCHEMA public FROM authenticated;
SELECT set_config('request.jwt.claims', '', false) IS NOT NULL AS claim_cleared;
DELETE FROM public.transactions WHERE user_id = :U_OWN;
DELETE FROM public.users WHERE clerk_id LIKE 'clerk_opening_%';
