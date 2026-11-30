-- AN ACCOUNT WITH NO PLAN IS READ-ONLY. NOTHING IS DELETED.
--
-- Owner's rulings, 29-30 Nov 2026: when a plan or the thirty-day trial ends,
-- the ledger stays exactly as it is. It can be read and exported, settings
-- can be changed and the account can be deleted, but nothing can be added to
-- it or edited until a plan is held again.
--
-- WHY HERE AND NOT IN THE APP. The browser writes the ledger straight to this
-- database under row security; there is no server in between to refuse. A
-- rule in the app alone would be a rule any script with a sign-in could walk
-- past. So the rule is in the database, on each ledger table.
--
-- ONE QUESTION, ONE FUNCTION. `requesting_user_holds_plan()` is the database's
-- copy of src/utils/subscriptionLive.ts and api/_lib/plan.ts, and says the
-- same thing: a row for this account, naming Premium or Pro, that is active
-- or being retried, or trialing with either Stripe behind it or an end date
-- still ahead. Bought, complimentary and the sign-up trial all hold a plan.
--
-- WHY A TRIGGER AND NOT A POLICY. A restrictive policy would do the refusing,
-- but silently for two of the three verbs: an UPDATE or DELETE that row
-- security filters out touches no rows and reports success. A person would
-- press Save, see nothing happen and never be told why. A statement trigger
-- refuses all three the same way, aloud, with one message the app can read
-- (`plan_required`) and a person can act on. It fires once per statement,
-- before any row is looked at.
--
-- WHO IT DOES NOT APPLY TO. The server: the bank sync, the Stripe webhook,
-- account deletion and the owner's plans desk all write with the service
-- role, which row security never applied to either, and they answer for
-- plans in their own code (api/_lib/plan.ts). The trigger stands aside for
-- `service_role` and for any role that bypasses row security.
--
-- READING IS UNTOUCHED. So is everything that is how a person has arranged
-- the app rather than what is in their ledger: preferences, dashboard
-- layouts, widget settings, notifications, phone registrations and dismissed
-- suggestions carry no trigger from this file.
--
-- ERASING IS NOT EDITING. `wipe_user_financial_data` (the app's "delete all my
-- data") sets a transaction-local flag the trigger honours for DELETE alone,
-- so a lapsed account can still clear its own ledger. The flag lets nobody
-- delete anything but their own rows: row security still stands in front.
--
-- WHO THIS CHANGES TODAY: nobody. Every account with a ledger holds a plan
-- (complimentary, or the thirty days 20261130000000 gave). It starts to
-- matter on the day the first trial ends.

CREATE OR REPLACE FUNCTION public.requesting_user_holds_plan()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.subscriptions s
    WHERE s.user_id = public.requesting_user_id()
      AND s.tier IN ('premium', 'pro')
      AND (
        s.status IN ('active', 'past_due')
        OR (
          s.status = 'trialing'
          AND (s.stripe_subscription_id IS NOT NULL OR s.trial_end > now())
        )
      )
  );
$$;

COMMENT ON FUNCTION public.requesting_user_holds_plan() IS
  'Whether the signed-in account holds a plan (bought, complimentary or the sign-up trial). The database''s copy of src/utils/subscriptionLive.ts; the read-only trigger asks it.';

REVOKE ALL ON FUNCTION public.requesting_user_holds_plan() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.requesting_user_holds_plan() TO anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.refuse_write_without_plan()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  -- The server, and anything row security does not apply to.
  IF current_user = 'service_role'
     OR EXISTS (
       SELECT 1 FROM pg_catalog.pg_roles r
       WHERE r.rolname = current_user AND (r.rolsuper OR r.rolbypassrls)
     ) THEN
    RETURN NULL;
  END IF;

  IF TG_OP = 'DELETE' AND current_setting('reckley.erasing', true) = 'on' THEN
    RETURN NULL;
  END IF;

  IF public.requesting_user_holds_plan() THEN
    RETURN NULL;
  END IF;

  RAISE EXCEPTION 'plan_required: this account holds no plan, so its ledger can be read and exported but not changed. Nothing has been deleted.'
    USING ERRCODE = 'P0001';
END;
$$;

COMMENT ON FUNCTION public.refuse_write_without_plan() IS
  'Statement trigger on every ledger table: refuses INSERT, UPDATE and DELETE from an account that holds no plan, aloud (plan_required). Stands aside for the service role, and for DELETE inside wipe_user_financial_data.';

DROP TRIGGER IF EXISTS accounts_need_a_plan ON public.accounts;
CREATE TRIGGER accounts_need_a_plan
  BEFORE INSERT OR UPDATE OR DELETE ON public.accounts
  FOR EACH STATEMENT EXECUTE FUNCTION public.refuse_write_without_plan();

DROP TRIGGER IF EXISTS transactions_need_a_plan ON public.transactions;
CREATE TRIGGER transactions_need_a_plan
  BEFORE INSERT OR UPDATE OR DELETE ON public.transactions
  FOR EACH STATEMENT EXECUTE FUNCTION public.refuse_write_without_plan();

DROP TRIGGER IF EXISTS transaction_splits_need_a_plan ON public.transaction_splits;
CREATE TRIGGER transaction_splits_need_a_plan
  BEFORE INSERT OR UPDATE OR DELETE ON public.transaction_splits
  FOR EACH STATEMENT EXECUTE FUNCTION public.refuse_write_without_plan();

DROP TRIGGER IF EXISTS categories_need_a_plan ON public.categories;
CREATE TRIGGER categories_need_a_plan
  BEFORE INSERT OR UPDATE OR DELETE ON public.categories
  FOR EACH STATEMENT EXECUTE FUNCTION public.refuse_write_without_plan();

DROP TRIGGER IF EXISTS budgets_need_a_plan ON public.budgets;
CREATE TRIGGER budgets_need_a_plan
  BEFORE INSERT OR UPDATE OR DELETE ON public.budgets
  FOR EACH STATEMENT EXECUTE FUNCTION public.refuse_write_without_plan();

DROP TRIGGER IF EXISTS goals_need_a_plan ON public.goals;
CREATE TRIGGER goals_need_a_plan
  BEFORE INSERT OR UPDATE OR DELETE ON public.goals
  FOR EACH STATEMENT EXECUTE FUNCTION public.refuse_write_without_plan();

DROP TRIGGER IF EXISTS goal_contributions_need_a_plan ON public.goal_contributions;
CREATE TRIGGER goal_contributions_need_a_plan
  BEFORE INSERT OR UPDATE OR DELETE ON public.goal_contributions
  FOR EACH STATEMENT EXECUTE FUNCTION public.refuse_write_without_plan();

DROP TRIGGER IF EXISTS recurring_transactions_need_a_plan ON public.recurring_transactions;
CREATE TRIGGER recurring_transactions_need_a_plan
  BEFORE INSERT OR UPDATE OR DELETE ON public.recurring_transactions
  FOR EACH STATEMENT EXECUTE FUNCTION public.refuse_write_without_plan();

DROP TRIGGER IF EXISTS investments_need_a_plan ON public.investments;
CREATE TRIGGER investments_need_a_plan
  BEFORE INSERT OR UPDATE OR DELETE ON public.investments
  FOR EACH STATEMENT EXECUTE FUNCTION public.refuse_write_without_plan();

DROP TRIGGER IF EXISTS investment_transactions_need_a_plan ON public.investment_transactions;
CREATE TRIGGER investment_transactions_need_a_plan
  BEFORE INSERT OR UPDATE OR DELETE ON public.investment_transactions
  FOR EACH STATEMENT EXECUTE FUNCTION public.refuse_write_without_plan();

DROP TRIGGER IF EXISTS investment_events_need_a_plan ON public.investment_events;
CREATE TRIGGER investment_events_need_a_plan
  BEFORE INSERT OR UPDATE OR DELETE ON public.investment_events
  FOR EACH STATEMENT EXECUTE FUNCTION public.refuse_write_without_plan();

DROP TRIGGER IF EXISTS investment_prices_need_a_plan ON public.investment_prices;
CREATE TRIGGER investment_prices_need_a_plan
  BEFORE INSERT OR UPDATE OR DELETE ON public.investment_prices
  FOR EACH STATEMENT EXECUTE FUNCTION public.refuse_write_without_plan();

DROP TRIGGER IF EXISTS import_rules_need_a_plan ON public.import_rules;
CREATE TRIGGER import_rules_need_a_plan
  BEFORE INSERT OR UPDATE OR DELETE ON public.import_rules
  FOR EACH STATEMENT EXECUTE FUNCTION public.refuse_write_without_plan();

DROP TRIGGER IF EXISTS custom_reports_need_a_plan ON public.custom_reports;
CREATE TRIGGER custom_reports_need_a_plan
  BEFORE INSERT OR UPDATE OR DELETE ON public.custom_reports
  FOR EACH STATEMENT EXECUTE FUNCTION public.refuse_write_without_plan();

DROP TRIGGER IF EXISTS forecast_adjustments_need_a_plan ON public.forecast_adjustments;
CREATE TRIGGER forecast_adjustments_need_a_plan
  BEFORE INSERT OR UPDATE OR DELETE ON public.forecast_adjustments
  FOR EACH STATEMENT EXECUTE FUNCTION public.refuse_write_without_plan();

-- The wipe, as it stood, with one line added: the flag the trigger reads.
CREATE OR REPLACE FUNCTION public.wipe_user_financial_data(p_confirm text, p_user_id uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
DECLARE
  v_owner  uuid;
  v_counts jsonb := '{}'::jsonb;
  v_n      bigint;
  v_row    record;
BEGIN
  IF p_confirm IS DISTINCT FROM 'DELETE EVERYTHING' THEN
    RAISE EXCEPTION 'wipe_not_confirmed: this erases every account, transaction, budget and goal in this login — the caller must pass the exact confirmation phrase'
      USING ERRCODE = 'P0001';
  END IF;

  v_owner := COALESCE(p_user_id, public.requesting_user_id());
  IF v_owner IS NULL THEN
    RAISE EXCEPTION 'owner_unknown: could not establish which account to clear'
      USING ERRCODE = '42501';
  END IF;

  -- Erasing is not editing (20261130120000). An account whose plan has ended
  -- is read-only, and the trigger that makes it so stands aside for this
  -- function alone, for the length of this transaction: a person can always
  -- clear their own ledger, whatever they are or are not paying.
  PERFORM set_config('reckley.erasing', 'on', true);

  -- Per-row audit BEFORE deleting, while the rows still exist to describe.
  FOR v_row IN SELECT * FROM public.transactions WHERE user_id = v_owner LOOP
    PERFORM public.write_financial_audit(
      v_owner, 'transaction', v_row.id, 'delete', to_jsonb(v_row), NULL);
  END LOOP;

  FOR v_row IN SELECT * FROM public.accounts WHERE user_id = v_owner LOOP
    PERFORM public.write_financial_audit(
      v_owner, 'account', v_row.id, 'delete', to_jsonb(v_row), NULL);
  END LOOP;

  -- Accounts first: categories and transactions follow by cascade.
  DELETE FROM public.accounts WHERE user_id = v_owner;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  v_counts := v_counts || jsonb_build_object('accounts', v_n);

  DELETE FROM public.transactions WHERE user_id = v_owner;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  v_counts := v_counts || jsonb_build_object('transactions', v_n);

  DELETE FROM public.categories WHERE user_id = v_owner;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  v_counts := v_counts || jsonb_build_object('categories', v_n);

  DELETE FROM public.budgets WHERE user_id = v_owner;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  v_counts := v_counts || jsonb_build_object('budgets', v_n);

  DELETE FROM public.goals WHERE user_id = v_owner;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  v_counts := v_counts || jsonb_build_object('goals', v_n);

  DELETE FROM public.investments WHERE user_id = v_owner;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  v_counts := v_counts || jsonb_build_object('investments', v_n);

  -- COUNTED, unlike the four below it, and the line between them is what the
  -- row IS rather than which table it sits in. A dismissal, a layout and a
  -- widget setting are all records of how somebody has arranged the app; a
  -- custom report is something they WROTE. A wipe that reported six numbers and
  -- silently took a year of composed reports with them would be under-reporting
  -- the loss in the one place a person is looking for its size.
  --
  -- It is also what the local edition already answers: `wipe_user_financial_data`
  -- in the crate returns a `custom_reports` count, and `npm run test:local-verbs`
  -- compares the two answers key for key. Leaving it uncounted here made five
  -- wipe specs fail with "row.custom_reports: 0 vs (absent)" — a divergence
  -- nobody had declared and nobody wanted.
  DELETE FROM public.custom_reports WHERE user_id = v_owner;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  v_counts := v_counts || jsonb_build_object('custom_reports', v_n);

  DELETE FROM public.suggestion_dismissals WHERE user_id = v_owner;
  -- Uncounted, WITH the dismissals rather than with the counted reports,
  -- and the line the reports migration drew is why: an adjustment is a
  -- JUDGMENT about how the ledger is read ("this one-off is not my typical
  -- month"), not work the person authored. The local crate's wipe puts it
  -- in the same uncounted loop, so `npm run test:local-verbs` sees the two
  -- engines answer with the same keys.
  DELETE FROM public.forecast_adjustments  WHERE user_id = v_owner;
  DELETE FROM public.dashboard_layouts     WHERE user_id = v_owner;
  DELETE FROM public.widget_preferences    WHERE user_id = v_owner;
  DELETE FROM public.notifications         WHERE user_id = v_owner;

  RETURN v_counts;
END;
$function$;
