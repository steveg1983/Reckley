/**
 * Which plan an account holds, asked on the server.
 *
 * Owner's rulings, 29 Nov 2026: two plans. Premium is the ledger; Pro adds
 * bank feeds and the Claude connection. Until this file, neither of those was
 * held to a plan anywhere but the pricing screen, so "Pro" was a word.
 *
 * ONE RULE FOR "STILL CARRIES ITS PLAN". Whether a subscriptions row counts
 * is decided by src/utils/subscriptionLive (the sign-up trial has nobody to
 * end it, so its end date is read there). This file adds only which plan the
 * row names.
 *
 * THREE WAYS TO HOLD PRO, AND THEY ARE THE SAME HERE: bought, complimentary
 * (active with no Stripe subscription) and the thirty-day sign-up trial. A
 * gate that told them apart would have to be wrong about one of them.
 *
 * A LOOKUP THAT FAILS IS NOT "NO PLAN". The reader throws, and the caller
 * answers 500. Refusing a paying customer their bank feeds because the
 * database blinked would be claiming something about their plan that nobody
 * checked.
 */

import type { SupabaseClient } from '@supabase/supabase-js';
import { isLiveSubscription } from '../../src/utils/subscriptionLive.js';
import { AuthError } from './auth.js';

export type HeldPlan = 'none' | 'premium' | 'pro';

export interface PlanRow {
  tier: string;
  status: string;
  stripe_subscription_id: string | null;
  trial_end: string | null;
}

/** The plan a row carries at `now`: none when there is no row or it has ended. */
export function heldPlan(row: PlanRow | null, now: Date): HeldPlan {
  if (!row) return 'none';
  const live = isLiveSubscription(
    { status: row.status, stripeSubscriptionId: row.stripe_subscription_id, trialEnd: row.trial_end },
    now
  );
  if (!live) return 'none';
  if (row.tier === 'pro') return 'pro';
  if (row.tier === 'premium') return 'premium';
  return 'none';
}

export class PlanLookupError extends Error {}

/** Read the account's plan. Throws PlanLookupError when the database does not answer. */
export async function readHeldPlan(supabase: SupabaseClient, userId: string, now: Date): Promise<HeldPlan> {
  const { data, error } = await supabase
    .from('subscriptions')
    .select('tier, status, stripe_subscription_id, trial_end')
    .eq('user_id', userId)
    .order('updated_at', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw new PlanLookupError(`subscriptions: ${error.message}`);
  return heldPlan((data as PlanRow | null) ?? null, now);
}

/** Whether the account holds Pro. Throws PlanLookupError when the database does not answer. */
export async function holdsPro(supabase: SupabaseClient, userId: string, now: Date = new Date()): Promise<boolean> {
  return (await readHeldPlan(supabase, userId, now)) === 'pro';
}

/** What a caller with no plan at all is told. The database says the same word (20261130120000). */
export const PLAN_REQUIRED_CODE = 'plan_required';

/**
 * Refuse unless the account holds a plan, Premium or Pro.
 *
 * AN ACCOUNT WITH NO PLAN IS READ-ONLY (owner, 30 Nov 2026). The browser's
 * own writes are refused by the database. The two routes that write a ledger
 * with the service role (the file import and the server-side delete) are not
 * seen by that trigger, so they ask here.
 */
export async function requirePlan(supabase: SupabaseClient, userId: string, now: Date = new Date()): Promise<void> {
  let plan: HeldPlan;
  try {
    plan = await readHeldPlan(supabase, userId, now);
  } catch (error) {
    console.error('[plan] lookup failed', { message: error instanceof Error ? error.message : String(error) });
    throw new AuthError('Your plan could not be checked just now. Nothing about it has changed. Try again.', 'plan_check_failed', 503);
  }
  if (plan === 'none') {
    throw new AuthError(
      'This account holds no plan, so its ledger can be read and exported but not changed. Nothing has been deleted.',
      PLAN_REQUIRED_CODE,
      403
    );
  }
}

/** What a caller without Pro is told. The code is what the app reads; the words are for a person. */
export const PRO_REQUIRED_CODE = 'pro_required';

/**
 * Refuse, as a 403 the handlers already know how to send, unless the account
 * holds Pro. `what` finishes the sentence: "Bank feeds are part of the Pro plan."
 */
export async function requirePro(supabase: SupabaseClient, userId: string, what: string, now: Date = new Date()): Promise<void> {
  let plan: HeldPlan;
  try {
    plan = await readHeldPlan(supabase, userId, now);
  } catch (error) {
    // Said as "could not be checked", through the branch every handler has
    // for AuthError, so no handler mistakes it for a bank that failed.
    console.error('[plan] lookup failed', { message: error instanceof Error ? error.message : String(error) });
    throw new AuthError('Your plan could not be checked just now. Nothing about it has changed. Try again.', 'plan_check_failed', 503);
  }
  if (plan !== 'pro') {
    throw new AuthError(`${what} are part of the Pro plan.`, PRO_REQUIRED_CODE, 403);
  }
}
