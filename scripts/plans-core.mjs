/**
 * WHAT THE PLANS DESK MAY DO TO A PLAN RECORD, decided without a database.
 *
 * `plans-desk.mjs` is the page; this is every decision it makes, kept apart so
 * a spec can state each one (src/test/plansCore.test.ts). The desk writes the
 * one row an account has in `public.subscriptions`, and that row is what the
 * whole app reads a plan from, so the rules here are few and they refuse more
 * than they allow.
 *
 * THE KINDS. They are the same reading `src/utils/subscriptionLive.ts` and
 * `api/_lib/plan.ts` give the row; the desk only names them for a person:
 *
 *   none           no row
 *   complimentary  active, no Stripe subscription: nothing paid, never ends
 *   trial          trialing, no Stripe subscription, end date ahead
 *   trial_ended    the same, end date passed (or missing)
 *   bought         a Stripe subscription that still carries its plan
 *   ended          a Stripe subscription that no longer does
 *
 * THE ONE HARD REFUSAL. A row with a Stripe subscription behind it belongs to
 * Stripe: the webhook writes it, and a customer is paying against it. The
 * desk never grants over, trials over or removes a BOUGHT plan. That is done
 * in Stripe, where the money is, and the webhook brings the row along.
 */

export const DAY_MS = 86_400_000;
const LIVE_STATUSES = new Set(['active', 'trialing', 'past_due']);

/**
 * @typedef {{ tier: string, status: string, stripe_subscription_id: string | null, trial_end: string | null }} PlanRow
 * @typedef {'none' | 'complimentary' | 'trial' | 'trial_ended' | 'bought' | 'ended'} PlanKind
 */

/**
 * How a row is held at `nowMs`.
 * @param {PlanRow | null} row
 * @param {number} nowMs
 * @returns {{ kind: PlanKind, tier: string | null, daysLeft: number | null }}
 */
export function describePlan(row, nowMs) {
  if (!row) return { kind: 'none', tier: null, daysLeft: null };
  if (row.stripe_subscription_id) {
    return { kind: LIVE_STATUSES.has(row.status) ? 'bought' : 'ended', tier: row.tier, daysLeft: null };
  }
  if (row.status === 'trialing') {
    const end = row.trial_end ? Date.parse(row.trial_end) : Number.NaN;
    if (Number.isNaN(end) || end <= nowMs) return { kind: 'trial_ended', tier: row.tier, daysLeft: 0 };
    return { kind: 'trial', tier: row.tier, daysLeft: Math.ceil((end - nowMs) / DAY_MS) };
  }
  if (row.status === 'active') return { kind: 'complimentary', tier: row.tier, daysLeft: null };
  return { kind: 'ended', tier: row.tier, daysLeft: null };
}

/** A whole number of days from 1 to 365, or a refusal in words. */
export function parseDays(value) {
  const text = String(value ?? '').trim();
  if (!/^\d{1,3}$/.test(text)) throw new Error('give the trial a whole number of days, from 1 to 365.');
  const days = Number(text);
  if (days < 1 || days > 365) throw new Error('give the trial a whole number of days, from 1 to 365.');
  return days;
}

const refuseBought = (kind, doing) => {
  if (kind === 'bought') {
    throw new Error(`this account is paying for its plan through Stripe, so the desk will not ${doing}. Change it in Stripe and the record follows.`);
  }
};

/**
 * What an action writes. `{ write: values }` replaces the account's row with
 * those values; `{ remove: true }` deletes it. Throws, in words, to refuse.
 *
 * @param {'grant' | 'trial' | 'remove'} action
 * @param {PlanRow | null} row
 * @param {number} nowMs
 * @param {unknown} [days]  for 'trial'
 */
export function changeFor(action, row, nowMs, days) {
  const { kind } = describePlan(row, nowMs);
  const cleared = {
    stripe_subscription_id: null,
    stripe_price_id: null,
    current_period_start: null,
    current_period_end: null,
    cancelled_at: null,
    cancel_at_period_end: false,
  };

  if (action === 'grant') {
    refuseBought(kind, 'give it a complimentary one over the top');
    if (kind === 'complimentary') throw new Error('this account already holds a complimentary plan.');
    return {
      write: { ...cleared, tier: 'pro', status: 'active', trial_start: null, trial_end: null },
    };
  }

  if (action === 'trial') {
    refuseBought(kind, 'put a trial over the top');
    const length = parseDays(days);
    return {
      write: {
        ...cleared,
        tier: 'pro',
        status: 'trialing',
        trial_start: new Date(nowMs).toISOString(),
        trial_end: new Date(nowMs + length * DAY_MS).toISOString(),
      },
    };
  }

  if (action === 'remove') {
    refuseBought(kind, 'remove it');
    if (kind === 'none') throw new Error('this account holds no plan, so there is nothing to remove.');
    if (kind === 'ended') throw new Error('this record is the history of a plan bought through Stripe; the desk leaves it alone.');
    return { remove: true };
  }

  throw new Error('the desk does not know that action.');
}

/** The sentence the page shows for a kind. */
export function labelFor(description) {
  const plan = description.tier === 'premium' ? 'Premium' : 'Pro';
  switch (description.kind) {
    case 'none':
      return 'No plan';
    case 'complimentary':
      return `${plan}, complimentary`;
    case 'trial':
      return `${plan} trial, ${description.daysLeft} ${description.daysLeft === 1 ? 'day' : 'days'} left`;
    case 'trial_ended':
      return 'Trial ended';
    case 'bought':
      return `${plan}, paid through Stripe`;
    default:
      return `${plan}, ended`;
  }
}
