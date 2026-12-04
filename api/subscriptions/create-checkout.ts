import type { VercelRequest, VercelResponse } from '@vercel/node';
import { AuthError, requireAuth } from '../_lib/auth.js';
import { setCorsHeaders, isRedirectUrlAllowed } from '../_lib/cors.js';
import { getServiceRoleSupabase } from '../_lib/supabase.js';
import {
  getStripe,
  getPriceIdForTier,
  holdsUnendedSubscription,
  isMissingInStripe,
  type BillingInterval,
  type PaidTier
} from '../_lib/stripe.js';
import { applyRateLimit } from '../_lib/rate-limit.js';
import { withSentry } from '../_lib/sentry.js';

interface CreateCheckoutRequest {
  planType?: string;
  interval?: string;
  successUrl?: string;
  cancelUrl?: string;
}

async function handler(req: VercelRequest, res: VercelResponse) {
  if (setCorsHeaders(req, res)) {
    return;
  }

  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Method not allowed', code: 'method_not_allowed' });
  }

  if (await applyRateLimit(req, res, { name: 'create-checkout', limit: 10, windowMs: 60_000 })) {
    return;
  }

  try {
    const auth = await requireAuth(req);
    const body = (req.body ?? {}) as CreateCheckoutRequest;

    // The client sends only a plan TYPE. The price is resolved server-side —
    // client-supplied prices are never trusted.
    const planType = body.planType === 'pro' ? 'pro' : body.planType === 'premium' ? 'premium' : null;
    if (!planType) {
      return res.status(400).json({ error: 'planType must be premium or pro', code: 'invalid_request' });
    }
    // Monthly unless yearly is asked for by name; anything else is refused
    // rather than quietly billed monthly.
    if (body.interval !== undefined && body.interval !== 'month' && body.interval !== 'year') {
      return res.status(400).json({ error: 'interval must be month or year', code: 'invalid_request' });
    }
    const interval: BillingInterval = body.interval === 'year' ? 'year' : 'month';

    // Redirect URLs must point at our own origins (open-redirect guard).
    const successUrl = typeof body.successUrl === 'string' && isRedirectUrlAllowed(body.successUrl)
      ? body.successUrl
      : null;
    const cancelUrl = typeof body.cancelUrl === 'string' && isRedirectUrlAllowed(body.cancelUrl)
      ? body.cancelUrl
      : null;
    if (!successUrl || !cancelUrl) {
      return res.status(400).json({ error: 'Invalid redirect URLs', code: 'invalid_request' });
    }

    const stripe = getStripe();
    const supabase = getServiceRoleSupabase();

    // Reuse the user's Stripe customer if one exists; create + persist otherwise.
    const userResult = await supabase
      .from('users')
      .select('id, email, stripe_customer_id')
      .eq('id', auth.userId)
      .maybeSingle();

    if (userResult.error || !userResult.data) {
      console.error('[create-checkout] User lookup failed', userResult.error);
      return res.status(500).json({ error: 'Failed to load user', code: 'internal_error' });
    }

    const user = userResult.data as { id: string; email: string; stripe_customer_id: string | null };

    let customerId = user.stripe_customer_id;
    if (customerId) {
      // ONE SUBSCRIPTION PER ACCOUNT, asked of Stripe and not of our own row:
      // a second Checkout beside a subscription that is still running makes a
      // second subscription, and both are charged. A plan is changed in the
      // billing portal. A customer id Stripe does not hold (one a sandbox
      // proof left behind) or has deleted is dropped, and a new one made.
      try {
        const customer = await stripe.customers.retrieve(customerId);
        if (customer.deleted) {
          customerId = null;
        } else {
          const held = await stripe.subscriptions.list({ customer: customerId, status: 'all', limit: 100 });
          if (holdsUnendedSubscription(held.data)) {
            return res.status(409).json({
              error: 'This account already has a subscription. Change it from your billing page.',
              code: 'already_subscribed'
            });
          }
        }
      } catch (error) {
        if (!isMissingInStripe(error)) throw error;
        customerId = null;
      }
    }
    if (!customerId) {
      const customer = await stripe.customers.create({
        email: user.email,
        metadata: { clerk_id: auth.clerkUserId, user_id: user.id }
      });
      customerId = customer.id;
      await supabase
        .from('users')
        .update({ stripe_customer_id: customerId })
        .eq('id', user.id);
    }

    const session = await stripe.checkout.sessions.create({
      mode: 'subscription',
      customer: customerId,
      line_items: [{ price: getPriceIdForTier(planType as PaidTier, interval), quantity: 1 }],
      success_url: successUrl,
      cancel_url: cancelUrl,
      subscription_data: {
        metadata: { clerk_id: auth.clerkUserId, user_id: user.id, tier: planType }
      },
      metadata: { clerk_id: auth.clerkUserId, user_id: user.id, tier: planType }
    });

    return res.status(200).json({
      success: true,
      data: { sessionId: session.id, url: session.url }
    });
  } catch (error) {
    if (error instanceof AuthError) {
      return res.status(error.status).json({ error: error.message, code: error.code });
    }
    console.error('[create-checkout] Failed', error);
    return res.status(500).json({ error: 'Failed to create checkout session', code: 'internal_error' });
  }
}

// Safety net: report any unhandled throw to Sentry (no-op without SENTRY_DSN).
export default withSentry(handler);
