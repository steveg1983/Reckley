/**
 * WHETHER A SUBSCRIPTION ROW STILL CARRIES ITS PLAN — one rule, read by the
 * browser and by the API (which imports this file, as it does budgetView).
 *
 * The free trial is the reason this exists (owner's rulings, 29 Nov 2026:
 * thirty days, everything in Pro, no card). A trial is a row the database
 * writes when an account is created: tier 'pro', status 'trialing', an end
 * date thirty days out, and NO Stripe subscription — nobody has been to
 * checkout. Stripe moves its own trials on when they end; nothing moves ours,
 * so the end date has to be read every time the row is. A trial row whose end
 * has passed carries no plan, whatever its status still says.
 *
 * A Stripe-run row (it has a subscription id) is Stripe's to end, and its
 * status is trusted as before.
 */

/** The trial's length, in days. The migration that writes the row says the same. */
export const TRIAL_DAYS = 30;

const LIVE_STATUSES = new Set(['active', 'trialing', 'past_due']);

export interface SubscriptionFacts {
  status: string;
  /** Stripe's subscription id, or null/empty for a row Stripe does not run. */
  stripeSubscriptionId: string | null | undefined;
  trialEnd: Date | string | null | undefined;
}

const toTime = (value: Date | string | null | undefined): number | null => {
  if (value === null || value === undefined) return null;
  const time = value instanceof Date ? value.getTime() : Date.parse(value);
  return Number.isFinite(time) ? time : null;
};

/** The trial the app gives at sign-up, as opposed to one Stripe runs. */
export function isAppTrial(facts: SubscriptionFacts): boolean {
  return facts.status === 'trialing' && !facts.stripeSubscriptionId;
}

/** Does this row still carry its plan at `now`? */
export function isLiveSubscription(facts: SubscriptionFacts, now: Date): boolean {
  if (!LIVE_STATUSES.has(facts.status)) return false;
  if (!isAppTrial(facts)) return true;
  const end = toTime(facts.trialEnd);
  // A trial with no end date is a malformed row, and gives nothing away.
  return end !== null && end > now.getTime();
}

/** Whole days of trial left, counting a part-day as a day; 0 once it is over. */
export function trialDaysLeft(trialEnd: Date | string | null | undefined, now: Date): number {
  const end = toTime(trialEnd);
  if (end === null) return 0;
  return Math.max(0, Math.ceil((end - now.getTime()) / 86_400_000));
}
