-- THIRTY DAYS FOR THE ACCOUNTS THAT WERE ALREADY HERE.
--
-- Owner's ruling, 29 Nov 2026. 20261129160000 gives a new account its
-- thirty-day Pro trial at sign-up and said of the accounts that already
-- existed: "What they are given is decided with the change that makes an
-- ended plan" mean something. This is that change: bank feeds and the Claude
-- connection are now held to Pro on the server (api/_lib/plan.ts).
--
-- So an account with no plan record at all is given the same thirty days, a
-- trial counted from the moment this runs. Without it, the day the gate
-- deploys would be the day those accounts lose their bank feeds with no
-- notice and no trial, which is a worse welcome than a stranger gets.
--
-- WHO THIS DOES NOT TOUCH. Any account that already has a record: a
-- complimentary plan (active, no Stripe subscription) never expires and is
-- left exactly as it is, and so is a trial already running. The table is
-- unique on the account, and ON CONFLICT leaves an existing row alone.
--
-- Safe to run twice: the second run finds every account with a record.

INSERT INTO public.subscriptions (user_id, user_id_text, tier, status, trial_start, trial_end)
SELECT u.id, u.clerk_id, 'pro', 'trialing', now(), now() + interval '30 days'
FROM public.users u
WHERE u.clerk_id IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM public.subscriptions s WHERE s.user_id = u.id)
ON CONFLICT (user_id_text) DO NOTHING;
