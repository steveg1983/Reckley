import { useOptionalSubscription } from '../contexts/SubscriptionContext';

/**
 * Whether this account holds Pro, as far as the browser knows.
 *
 * Bank feeds and the Claude connection are Pro (owner, 29 Nov 2026), and the
 * server is what holds them to it (api/_lib/plan.ts). This is only so a screen
 * can say so before a person presses something that would be refused.
 *
 * THREE ANSWERS, AND THE THIRD MATTERS. `null` is "not known": the plan is
 * still loading, the lookup failed, the screen is drawn outside the plan
 * provider, or the server has not yet answered for the person signed in.
 * Not known is never treated as "no": a screen that hid a paying
 * customer's banks because a request was slow would be claiming something
 * about their plan that nobody had checked.
 *
 * NOBODY SIGNED IN IS "NOT KNOWN" TOO (1 Dec 2026). The provider rests at
 * "not loading, no plan" for a signed-out visitor, and for a signed-in person
 * until the plan is first asked for. Read as "no", that told a visitor with
 * no account that their plan had ended. `planRead` is the server having
 * answered, which is the only thing a "no" may stand on.
 */
function usePlanTier(): 'premium' | 'pro' | 'none' | null {
  const subscription = useOptionalSubscription();
  if (!subscription || !subscription.planRead || subscription.isLoading || subscription.error) {
    return null;
  }
  return subscription.tier === 'premium' || subscription.tier === 'pro' ? subscription.tier : 'none';
}

export function useHoldsPro(): boolean | null {
  const tier = usePlanTier();
  return tier === null ? null : tier === 'pro';
}

/**
 * Whether this account holds ANY plan, Premium or Pro, with the same three
 * answers. An account that holds none is read-only (owner, 30 Nov 2026): the
 * database refuses its writes, and this is so the app can say so first.
 */
export function useHoldsPlan(): boolean | null {
  const tier = usePlanTier();
  return tier === null ? null : tier !== 'none';
}

/**
 * Whether the last payment failed and the plan is still held while the card is
 * tried again. True only when the server has said so: anything not known is
 * false, because a paying customer must never be told otherwise by a slow
 * request.
 */
export function usePaymentFailed(): boolean {
  const subscription = useOptionalSubscription();
  const tier = usePlanTier();
  return tier !== null && tier !== 'none' && subscription?.subscription?.status === 'past_due';
}
