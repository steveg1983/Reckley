import { useOptionalSubscription } from '../contexts/SubscriptionContext';

/**
 * Whether this account holds Pro, as far as the browser knows.
 *
 * Bank feeds and the Claude connection are Pro (owner, 29 Nov 2026), and the
 * server is what holds them to it (api/_lib/plan.ts). This is only so a screen
 * can say so before a person presses something that would be refused.
 *
 * THREE ANSWERS, AND THE THIRD MATTERS. `null` is "not known": the plan is
 * still loading, the lookup failed, or the screen is drawn outside the plan
 * provider. Not known is never treated as "no": a screen that hid a paying
 * customer's banks because a request was slow would be claiming something
 * about their plan that nobody had checked.
 */
export function useHoldsPro(): boolean | null {
  const subscription = useOptionalSubscription();
  if (!subscription || subscription.isLoading || subscription.error) {
    return null;
  }
  return subscription.tier === 'pro';
}

/**
 * Whether this account holds ANY plan, Premium or Pro, with the same three
 * answers. An account that holds none is read-only (owner, 30 Nov 2026): the
 * database refuses its writes, and this is so the app can say so first.
 */
export function useHoldsPlan(): boolean | null {
  const subscription = useOptionalSubscription();
  if (!subscription || subscription.isLoading || subscription.error) {
    return null;
  }
  return subscription.tier === 'premium' || subscription.tier === 'pro';
}
