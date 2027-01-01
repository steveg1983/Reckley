-- ============================================================================
-- CHANGING AN OPENING BALANCE MOVES THE BALANCE
-- ============================================================================
-- Apply with `npm run db:migrate` (supabase/migrations/README.md, rule 1).
-- Apply it BEFORE the matching client: that client saves a changed opening
-- balance through this function and nothing else.
--
-- An account's balance is its opening balance plus its transactions. Account
-- Settings wrote the opening balance alone, so a corrected one left the balance
-- where it was, out by the size of the correction. The desktop's core has
-- always moved both (crates/wealth-core, verbs/update_account.rs).
--
-- A FUNCTION AND NOT A TRIGGER, because moving the opening balance alone is
-- sometimes right: the bank feed's first import does it, where the balance
-- already holds the rows that are arriving (import_bank_transactions_atomic).
-- A trigger could not tell the two apart.
--
-- INVOKER, so row security, the plan guard and the audit apply as they do to
-- any other edit. It corrects no stored balance: nothing here runs on its own.
-- ============================================================================

BEGIN;

CREATE OR REPLACE FUNCTION public.set_opening_balance(
  p_account_id uuid,
  p_opening    numeric,
  p_user_id    uuid DEFAULT NULL
)
RETURNS public.accounts
LANGUAGE plpgsql SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_account public.accounts;
BEGIN
  IF p_opening IS NULL THEN
    RAISE EXCEPTION 'opening_balance_missing' USING ERRCODE = '22004';
  END IF;
  -- Both right-hand sides read the OLD row, so the two move together.
  UPDATE public.accounts
     SET balance         = COALESCE(balance, 0) + (p_opening - COALESCE(initial_balance, 0)),
         initial_balance = p_opening
   WHERE id = p_account_id
     AND (p_user_id IS NULL OR user_id = p_user_id)
  RETURNING * INTO v_account;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'account_not_found' USING ERRCODE = 'P0002',
      HINT = 'The account no longer exists, or is not yours.';
  END IF;
  RETURN v_account;
END;
$$;

COMMENT ON FUNCTION public.set_opening_balance(uuid, numeric, uuid) IS
  'Sets an account''s opening balance and moves its balance by the same difference, in one statement.';

-- FROM PUBLIC, anon by name: revoking PUBLIC alone leaves Supabase's own grant
-- to anon (20260725120000).
REVOKE ALL ON FUNCTION public.set_opening_balance(uuid, numeric, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_opening_balance(uuid, numeric, uuid) TO authenticated, service_role;

COMMIT;
