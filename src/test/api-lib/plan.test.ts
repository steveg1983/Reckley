/**
 * WHICH PLAN AN ACCOUNT HOLDS, ON THE SERVER (owner, 29 Nov 2026).
 *
 * Bank feeds and the Claude connection are Pro. These pin the three ways to
 * hold it, what does not count, and that a lookup which fails is never
 * reported as "no plan".
 */

import { describe, it, expect, vi } from 'vitest';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import {
  heldPlan,
  holdsPro,
  requirePlan,
  requirePro,
  PlanLookupError,
  PLAN_REQUIRED_CODE,
  PRO_REQUIRED_CODE,
  type PlanRow,
} from '../../../api/_lib/plan';
import { AuthError } from '../../../api/_lib/auth';

const NOW = new Date('2026-12-01T12:00:00Z');
const inDays = (days: number): string => new Date(NOW.getTime() + days * 86_400_000).toISOString();

const row = (overrides: Partial<PlanRow>): PlanRow => ({
  tier: 'pro',
  status: 'active',
  stripe_subscription_id: null,
  trial_end: null,
  ...overrides,
});

/**
 * A real Supabase client over a transport that answers one way: the rows
 * PostgREST would send back, or a failure. Nothing is cast; the client does
 * its own reading of the response, as it does in production.
 */
const clientAnswering = (result: { data: PlanRow | null; error: { message: string } | null }): SupabaseClient =>
  createClient('http://plan-spec.invalid', 'spec-key', {
    auth: { persistSession: false, autoRefreshToken: false },
    global: {
      fetch: async () =>
        result.error
          ? new Response(JSON.stringify({ message: result.error.message }), {
              status: 500,
              headers: { 'Content-Type': 'application/json' },
            })
          : new Response(JSON.stringify(result.data ? [result.data] : []), {
              status: 200,
              headers: { 'Content-Type': 'application/json' },
            }),
    },
  });

describe('the plan a row carries', () => {
  it('no row is no plan', () => {
    expect(heldPlan(null, NOW)).toBe('none');
  });

  it('Pro is held three ways: bought, complimentary, and the sign-up trial', () => {
    expect(heldPlan(row({ stripe_subscription_id: 'sub_1' }), NOW)).toBe('pro');
    expect(heldPlan(row({}), NOW)).toBe('pro');
    expect(heldPlan(row({ status: 'trialing', trial_end: inDays(10) }), NOW)).toBe('pro');
  });

  it('a sign-up trial past its end date holds nothing, whatever its status says', () => {
    expect(heldPlan(row({ status: 'trialing', trial_end: inDays(-1) }), NOW)).toBe('none');
  });

  it('Premium is a plan, and it is not Pro', () => {
    expect(heldPlan(row({ tier: 'premium', stripe_subscription_id: 'sub_1' }), NOW)).toBe('premium');
  });

  it('an ended subscription holds nothing', () => {
    expect(heldPlan(row({ status: 'cancelled', stripe_subscription_id: 'sub_1' }), NOW)).toBe('none');
  });

  it('a tier this code does not know gives nothing away', () => {
    expect(heldPlan(row({ tier: 'enterprise' }), NOW)).toBe('none');
  });
});

describe('asking the database', () => {
  it('holdsPro is true for Pro and false for Premium or nothing', async () => {
    expect(await holdsPro(clientAnswering({ data: row({}), error: null }), 'u', NOW)).toBe(true);
    expect(await holdsPro(clientAnswering({ data: row({ tier: 'premium' }), error: null }), 'u', NOW)).toBe(false);
    expect(await holdsPro(clientAnswering({ data: null, error: null }), 'u', NOW)).toBe(false);
  });

  it('a lookup that fails throws: it is never "no plan"', async () => {
    const client = clientAnswering({ data: null, error: { message: 'timeout' } });
    await expect(holdsPro(client, 'u', NOW)).rejects.toBeInstanceOf(PlanLookupError);
  });
});

describe('requirePro, as the handlers meet it', () => {
  it('passes an account that holds Pro', async () => {
    await expect(requirePro(clientAnswering({ data: row({}), error: null }), 'u', 'Bank feeds', NOW)).resolves.toBeUndefined();
  });

  it('refuses Premium with a 403 the app can read and a sentence a person can', async () => {
    const attempt = requirePro(clientAnswering({ data: row({ tier: 'premium' }), error: null }), 'u', 'Bank feeds', NOW);
    await expect(attempt).rejects.toBeInstanceOf(AuthError);
    await expect(attempt).rejects.toMatchObject({ status: 403, code: PRO_REQUIRED_CODE, message: 'Bank feeds are part of the Pro plan.' });
  });

  it('says "could not be checked" as a 503 when the lookup fails, never a refusal', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const attempt = requirePro(clientAnswering({ data: null, error: { message: 'timeout' } }), 'u', 'Bank feeds', NOW);
    await expect(attempt).rejects.toMatchObject({ status: 503, code: 'plan_check_failed' });
  });
});

/**
 * READ-ONLY WITHOUT A PLAN (owner, 30 Nov 2026). The two routes that write a
 * ledger with the service role ask this; the database refuses the browser's
 * own writes with the same word.
 */
describe('requirePlan, for the routes that write a ledger', () => {
  it('passes Premium and Pro alike, however the plan is held', async () => {
    await expect(requirePlan(clientAnswering({ data: row({ tier: 'premium', stripe_subscription_id: 'sub_1' }), error: null }), 'u', NOW)).resolves.toBeUndefined();
    await expect(requirePlan(clientAnswering({ data: row({}), error: null }), 'u', NOW)).resolves.toBeUndefined();
    await expect(requirePlan(clientAnswering({ data: row({ status: 'trialing', trial_end: inDays(3) }), error: null }), 'u', NOW)).resolves.toBeUndefined();
  });

  it('refuses an account with no plan, by the name the database uses, and says nothing was deleted', async () => {
    const attempt = requirePlan(clientAnswering({ data: null, error: null }), 'u', NOW);
    await expect(attempt).rejects.toBeInstanceOf(AuthError);
    await expect(attempt).rejects.toMatchObject({ status: 403, code: PLAN_REQUIRED_CODE });
    await expect(attempt).rejects.toThrow(/Nothing has been deleted/);
    expect(PLAN_REQUIRED_CODE).toBe('plan_required');
  });

  it('refuses a trial that has ended', async () => {
    const ended = row({ status: 'trialing', trial_end: inDays(-1) });
    await expect(requirePlan(clientAnswering({ data: ended, error: null }), 'u', NOW)).rejects.toMatchObject({ code: PLAN_REQUIRED_CODE });
  });

  it('says "could not be checked" as a 503 when the lookup fails, never read-only', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const attempt = requirePlan(clientAnswering({ data: null, error: { message: 'timeout' } }), 'u', NOW);
    await expect(attempt).rejects.toMatchObject({ status: 503, code: 'plan_check_failed' });
  });
});
