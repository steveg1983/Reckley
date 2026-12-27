import type Stripe from 'stripe';
import { getPlanForPriceId, type BillingInterval, type PaidTier } from './stripe.js';

/**
 * A plan change that is booked and has not happened yet (27 Dec 2026).
 *
 * A downgrade takes effect at the end of the paid period (owner, 14 Dec 2026).
 * Stripe holds one as a schedule beside the subscription, whose own price does
 * not move until the day, so nothing in our `subscriptions` row says it is
 * coming: the first person to book one was told only "Renews on 27 January".
 *
 * ASKED OF STRIPE, NOT COPIED INTO OUR TABLE. One page shows it, and a copy
 * would need its own events to be told when a booking is changed or withdrawn.
 */
export interface ScheduledChange {
  tier: PaidTier;
  interval: BillingInterval;
  /** The moment it happens, ISO 8601. */
  at: string;
}

const priceIdOf = (price: string | { id: string }): string => (typeof price === 'string' ? price : price.id);

/**
 * The booked change on a subscription read with its schedule expanded, or null
 * when none is booked. THROWS when one is booked and cannot be named, so that
 * "we could not tell" is never answered as "nothing is booked".
 */
export const scheduledChangeOf = (subscription: Stripe.Subscription, now: Date): ScheduledChange | null => {
  const schedule = subscription.schedule;
  if (!schedule) return null;
  if (typeof schedule === 'string') {
    throw new Error(`Schedule ${schedule} was not read with its subscription`);
  }
  if (schedule.status !== 'active' && schedule.status !== 'not_started') return null;

  const nowSeconds = now.getTime() / 1000;
  const next = schedule.phases
    .filter((phase) => phase.start_date > nowSeconds)
    .sort((a, b) => a.start_date - b.start_date)[0];
  if (!next) return null;

  const nextItem = next.items[0];
  const nextPriceId = nextItem ? priceIdOf(nextItem.price) : null;
  if (nextPriceId !== null && nextPriceId === subscription.items.data[0]?.price?.id) return null;

  const plan = nextPriceId === null ? null : getPlanForPriceId(nextPriceId);
  if (!plan) {
    throw new Error(`Schedule ${schedule.id} moves to a price this deployment does not know (${nextPriceId ?? 'none'})`);
  }
  return { ...plan, at: new Date(next.start_date * 1000).toISOString() };
};

/** Long enough for Stripe on a slow day, short enough not to hold the page. */
const ASK_TIMEOUT_MS = 4_000;

/**
 * Ask Stripe. `undefined` is "not known": the plan itself is already read from
 * our own table, and it must not go unshown because this could not be.
 */
export const readScheduledChange = async (
  stripe: Pick<Stripe, 'subscriptions'>,
  subscriptionId: string,
  now: Date
): Promise<ScheduledChange | null | undefined> => {
  try {
    const subscription = await stripe.subscriptions.retrieve(
      subscriptionId,
      { expand: ['schedule'] },
      { timeout: ASK_TIMEOUT_MS, maxNetworkRetries: 0 }
    );
    return scheduledChangeOf(subscription, now);
  } catch (error) {
    console.error('[subscription-status] The booked plan change could not be read', error);
    return undefined;
  }
};
