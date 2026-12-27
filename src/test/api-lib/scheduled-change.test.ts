/**
 * A BOOKED PLAN CHANGE IS SAID (27 Dec 2026). A sandbox account that had booked
 * Premium for the end of its Pro month was told only that Pro renews. What is
 * held here: the change is read from Stripe's schedule, and "could not tell"
 * is never answered as "nothing is booked".
 */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import type Stripe from 'stripe';
import { readScheduledChange } from '../../../api/_lib/scheduled-change';

const PRICES: Record<string, string> = {
  STRIPE_PRICE_PREMIUM_MONTHLY: 'price_premium_month',
  STRIPE_PRICE_PRO_MONTHLY: 'price_pro_month',
  STRIPE_PRICE_PREMIUM_YEARLY: 'price_premium_year',
  STRIPE_PRICE_PRO_YEARLY: 'price_pro_year'
};

const NOW = new Date('2026-12-27T12:00:00Z');
const START = Date.parse('2026-12-27T00:00:00Z') / 1000;
const RENEWAL = Date.parse('2027-01-27T00:00:00Z') / 1000;

const phase = (price: string, start: number, end: number): unknown => ({
  start_date: start,
  end_date: end,
  items: [{ price }]
});

const scheduleTo = (price: string, status = 'active'): unknown => ({
  id: 'sub_sched_1',
  status,
  phases: [phase('price_pro_month', START, RENEWAL), phase(price, RENEWAL, RENEWAL + 1)]
});

/** Stripe answering with one subscription on Pro monthly and this schedule. */
const ask = async (schedule: unknown) => {
  const retrieve = vi.fn(async () => ({ id: 'sub_1', items: { data: [{ price: { id: 'price_pro_month' } }] }, schedule }));
  const stripe: Pick<Stripe, 'subscriptions'> = Object.create({ subscriptions: { retrieve } });
  return { answer: await readScheduledChange(stripe, 'sub_1', NOW), retrieve };
};

describe('a booked plan change', () => {
  const saved: Record<string, string | undefined> = {};

  beforeEach(() => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    for (const [name, value] of Object.entries(PRICES)) {
      saved[name] = process.env[name];
      process.env[name] = value;
    }
  });

  afterEach(() => {
    vi.restoreAllMocks();
    for (const name of Object.keys(PRICES)) {
      if (saved[name] === undefined) delete process.env[name];
      else process.env[name] = saved[name];
    }
  });

  it('names the plan, how it is billed and the day, from the schedule read with the subscription', async () => {
    const { answer, retrieve } = await ask(scheduleTo('price_premium_month'));

    expect(answer).toEqual({ tier: 'premium', interval: 'month', at: '2027-01-27T00:00:00.000Z' });
    expect(retrieve).toHaveBeenCalledWith('sub_1', { expand: ['schedule'] }, expect.objectContaining({ maxNetworkRetries: 0 }));
  });

  it('sees a change of how often the same plan is billed', async () => {
    expect((await ask(scheduleTo('price_pro_year'))).answer).toMatchObject({ tier: 'pro', interval: 'year' });
  });

  it('is null when nothing is booked, the schedule is over, or the price stays the same', async () => {
    expect((await ask(null)).answer).toBeNull();
    expect((await ask(scheduleTo('price_premium_month', 'released'))).answer).toBeNull();
    expect((await ask(scheduleTo('price_pro_month'))).answer).toBeNull();
    expect((await ask({ id: 's', status: 'active', phases: [phase('price_pro_month', START, RENEWAL)] })).answer).toBeNull();
  });

  it('is not known, never "nothing booked", when the change cannot be named', async () => {
    expect((await ask(scheduleTo('price_nobody_knows'))).answer).toBeUndefined();
    expect((await ask('sub_sched_1')).answer).toBeUndefined();
  });

  it('is not known when Stripe does not answer', async () => {
    const stripe: Pick<Stripe, 'subscriptions'> = Object.create({
      subscriptions: { retrieve: async () => { throw new Error('timed out'); } }
    });
    expect(await readScheduledChange(stripe, 'sub_1', NOW)).toBeUndefined();
  });
});
