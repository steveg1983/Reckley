-- A THIRTY-DAY TRIAL, STARTED WHEN AN ACCOUNT IS CREATED.
--
-- Owner's rulings, 29 Nov 2026: thirty days, everything in Pro, no card.
--
-- The trial is a row in public.subscriptions with tier 'pro', status
-- 'trialing', an end date thirty days out, and NO Stripe subscription:
-- nobody has been to checkout. Everything that reads a plan already treats
-- 'trialing' as carrying it. What is new is that nothing ends this row (Stripe
-- ends its own trials; this one is ours), so every reader checks the end date
-- through src/utils/subscriptionLive.ts. The thirty days here and TRIAL_DAYS
-- there say the same thing.
--
-- WHY A TRIGGER. The browser creates its own public.users row, under RLS, and
-- may not write public.subscriptions at all (only service_role does). So the
-- trial is given by the database, at the one moment an account comes into
-- being, and cannot be asked for twice: the table is unique on the account.
--
-- A FAILED TRIAL MUST NOT FAIL A SIGN-UP. If the insert is refused for any
-- reason the account is still created, without a trial, and a warning is
-- logged. Losing a trial is recoverable by hand; losing a sign-up is not.
--
-- ACCOUNTS THAT ALREADY EXIST get nothing from this migration. What they are
-- given is decided with the change that makes an ended plan read-only.

CREATE OR REPLACE FUNCTION public.start_signup_trial()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  BEGIN
    INSERT INTO public.subscriptions (user_id, user_id_text, tier, status, trial_start, trial_end)
    VALUES (NEW.id, NEW.clerk_id, 'pro', 'trialing', now(), now() + interval '30 days')
    ON CONFLICT (user_id_text) DO NOTHING;
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'start_signup_trial: no trial for user % (%)', NEW.id, SQLERRM;
  END;
  RETURN NEW;
END;
$$;

COMMENT ON FUNCTION public.start_signup_trial() IS
  'Gives a new account its thirty-day Pro trial: a subscriptions row with status trialing, an end date, and no Stripe subscription. Never fails the sign-up.';

REVOKE ALL ON FUNCTION public.start_signup_trial() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS users_start_signup_trial ON public.users;
CREATE TRIGGER users_start_signup_trial
  AFTER INSERT ON public.users
  FOR EACH ROW
  EXECUTE FUNCTION public.start_signup_trial();
