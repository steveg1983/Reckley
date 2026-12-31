/**
 * SubscriptionPage Component - Main subscription management interface
 * 
 * Features:
 * - Pricing plans display
 * - Payment processing
 * - Billing dashboard
 * - Stripe Elements provider
 */

import React, { useState, useEffect, useCallback } from 'react';
import { useUser, useSession } from '@clerk/clerk-react';
import StripeService, { CheckoutRefused } from '../../services/stripeService';
import PricingPlans, { type BillingChoice } from './PricingPlans';
import BillingDashboard from './BillingDashboard';
import type { SubscriptionPlan, SubscriptionProduct, UserSubscription } from '../../types/subscription';
import { isAppTrial, trialDaysLeft, type SubscriptionFacts } from '../../utils/subscriptionLive';
import { NOT_SOLD_HERE, plansAreSoldHere } from '../../utils/plansOnSale';

const trialFactsOf = (subscription: UserSubscription): SubscriptionFacts => ({
  status: subscription.status,
  stripeSubscriptionId: subscription.stripeSubscriptionId,
  trialEnd: subscription.trialEnd
});

type ViewMode = 'plans' | 'billing';

/**
 * BACK FROM CHECKOUT. Stripe returns the person here the moment the card is
 * taken; the plan is written by a webhook, which usually lands a second or
 * two later and can take longer. So the page asks again, a few times, and
 * says which of the three it is: still arriving, arrived, or not seen yet.
 * It never says "active" on the strength of the address alone.
 */
const RETURN_FLAG = 'success';
const RETURN_ASKS = 10;
const RETURN_ASK_EVERY_MS = 2000;
type CheckoutReturn = 'none' | 'arriving' | 'arrived' | 'not_yet';

const cameBackFromCheckout = (): boolean =>
  new URLSearchParams(window.location.search).get(RETURN_FLAG) === 'true';

const boughtPlan = (subscription: UserSubscription | null): boolean =>
  subscription !== null && Boolean(subscription.stripeSubscriptionId);

interface SubscriptionPageProps {
  defaultView?: ViewMode;
  className?: string;
}

export default function SubscriptionPage({
  defaultView = 'plans',
  className = ''
}: SubscriptionPageProps): React.JSX.Element {
  const { isSignedIn } = useUser();
  const { session } = useSession();
  const [currentView, setCurrentView] = useState<ViewMode>(defaultView);
  const [currentSubscription, setCurrentSubscription] = useState<UserSubscription | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  // Why a plan could not be bought or changed. Apart from `error`, which says
  // the plan could not be CHECKED: a refused checkout is not that.
  const [checkoutProblem, setCheckoutProblem] = useState<string | null>(null);
  const [checkoutReturn, setCheckoutReturn] = useState<CheckoutReturn>(() =>
    cameBackFromCheckout() ? 'arriving' : 'none'
  );

  /**
   * No sign-in token is a check that could not be made, never "no plan": this
   * page used to answer it with the plans, or with "No plan" in the iPhone app,
   * to somebody who holds one.
   */
  const loadCurrentSubscription = useCallback(async (): Promise<void> => {
    setIsLoading(true);
    setError(null);

    try {
      const token = await session?.getToken();
      if (!token) {
        throw new Error('No sign-in token was available to read the plan with');
      }

      const subscription = await StripeService.getCurrentSubscription(token, { withScheduledChange: true });
      setCurrentSubscription(subscription);

      // A bought plan opens on its billing. The sign-up trial has no billing
      // (nothing paid, no card, no Stripe customer), so it stays on the plans.
      if (subscription && !isAppTrial(trialFactsOf(subscription)) && defaultView === 'plans') {
        setCurrentView('billing');
      }
    } catch (err) {
      console.error('Error loading subscription:', err);
      setError('Failed to load subscription information');
    } finally {
      setIsLoading(false);
    }
  }, [defaultView, session]);

  useEffect(() => {
    // Undefined is Clerk still starting: neither signed in nor signed out yet.
    if (isSignedIn === undefined) return;
    if (isSignedIn) void loadCurrentSubscription();
    else setIsLoading(false);
  }, [isSignedIn, loadCurrentSubscription]);

  // The plan asked for again after a return from checkout, until the webhook
  // has written it or the asking has gone on long enough.
  useEffect(() => {
    if (checkoutReturn !== 'arriving' || !session) return undefined;
    let stopped = false;

    const ask = async (asksLeft: number): Promise<void> => {
      if (stopped) return;
      try {
        const token = await session.getToken();
        const subscription = token
          ? await StripeService.getCurrentSubscription(token, { withScheduledChange: true })
          : null;
        if (stopped) return;
        if (boughtPlan(subscription)) {
          setCurrentSubscription(subscription);
          setError(null);
          setCurrentView('billing');
          setCheckoutReturn('arrived');
          return;
        }
      } catch (err) {
        console.error('Error checking for the new plan:', err);
      }
      if (asksLeft <= 1) {
        setCheckoutReturn('not_yet');
        return;
      }
      window.setTimeout(() => { void ask(asksLeft - 1); }, RETURN_ASK_EVERY_MS);
    };

    // The flag comes off the address, so a reload does not start this again.
    const url = new URL(window.location.href);
    url.searchParams.delete(RETURN_FLAG);
    window.history.replaceState(window.history.state, '', `${url.pathname}${url.search}${url.hash}`);

    void ask(RETURN_ASKS);
    return () => { stopped = true; };
  }, [checkoutReturn, session]);

  const handleSelectPlan = async (plan: SubscriptionProduct, interval: BillingChoice = 'month') => {
    setCheckoutProblem(null);

    // There is no free plan to choose: the catalogue's 'free' entry stands for
    // an account holding no plan, and the plans screen draws no card for it.
    if (plan.tier === 'free') {
      return;
    }

    const signedOut = 'You have been signed out, so nothing was started. Sign in again and retry.';
    const notStarted = 'That could not be started just now. Nothing has been charged and your plan has not changed. Try again.';

    try {
      if (!session) {
        setCheckoutProblem(signedOut);
        return;
      }

      setIsLoading(true);
      const token = await session.getToken();
      if (!token) {
        setCheckoutProblem(signedOut);
        return;
      }

      // A PLAN ALREADY BOUGHT IS CHANGED, NOT BOUGHT AGAIN. A second checkout
      // would be a second subscription, charged beside the first; the billing
      // portal moves the one subscription to the other plan. The server
      // refuses the second checkout too, for a browser that did not know.
      if (boughtPlan(currentSubscription)) {
        window.location.assign(await StripeService.createPortalSession(token));
        return;
      }

      const { url } = await StripeService.createCheckoutSession(
        plan.tier as 'premium' | 'pro',
        token,
        interval
      );

      if (url) {
        window.location.assign(url);
      } else {
        setCheckoutProblem(notStarted);
      }
    } catch (err) {
      console.error('Error creating checkout:', err);
      if (err instanceof CheckoutRefused && err.code === 'already_subscribed') {
        setCheckoutProblem('This account already has a plan, so a second one was not started. Open "Your plan" to change it.');
      } else {
        setCheckoutProblem(notStarted);
      }
    } finally {
      setIsLoading(false);
    }
  };

  const onTrial = currentSubscription !== null && isAppTrial(trialFactsOf(currentSubscription));
  // Held with nothing paid: active, and no Stripe subscription behind it.
  const complimentary = currentSubscription !== null && !onTrial && !currentSubscription.stripeSubscriptionId;
  const trialLeft = onTrial ? trialDaysLeft(currentSubscription?.trialEnd, new Date()) : null;

  // What has been BOUGHT. A trial holds Pro without having bought it, so on
  // the plans it counts as nothing held: both plans stay choosable.
  const getCurrentTier = (): SubscriptionPlan => {
    if (onTrial) {
      return 'free';
    }
    if (currentSubscription?.tier) {
      return currentSubscription.tier;
    }
    if (currentSubscription?.plan) {
      return currentSubscription.plan;
    }
    return 'free';
  };

  if (isSignedIn === false) {
    return (
      <div className={`text-center py-12 ${className}`}>
        <div className="max-w-md mx-auto">
          <h2 className="text-2xl font-bold text-gray-900 dark:text-white mb-4">
            Sign In Required
          </h2>
          <p className="text-gray-600 dark:text-gray-400 mb-6">
            Please sign in to manage your subscription and access premium features.
          </p>
          <button
            onClick={() => window.location.href = '/sign-in'}
            className="px-6 py-3 bg-[#1a2332] text-white rounded-lg hover:bg-[#2d3a4d] transition-colors"
          >
            Sign In
          </button>
        </div>
      </div>
    );
  }

  if (isLoading) {
    return (
      <div className={`flex items-center justify-center py-12 ${className}`}>
        <div className="text-center">
          <div className="w-8 h-8 border-2 border-line-strong dark:border-[#94a3b8] border-t-transparent rounded-full animate-spin mx-auto mb-4"></div>
          <p className="text-gray-600 dark:text-gray-400">Loading subscription information...</p>
        </div>
      </div>
    );
  }

  // THE iPHONE APP SELLS NOTHING (utils/plansOnSale). It says what plan the
  // account holds, or that it holds none and what that means, and draws no
  // price, no plan to choose and no way to billing.
  if (!plansAreSoldHere()) {
    return (
      <div className={`min-h-screen bg-gray-50 dark:bg-gray-900 ${className}`}>
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
          <div className="mb-8">
            <h1 className="text-3xl font-bold text-gray-900 dark:text-white">Your plan</h1>
          </div>
          {error ? (
            <p role="alert" className="text-red-800 dark:text-red-200">
              Your plan could not be checked just now. Nothing has changed about it.{' '}
              <button type="button" onClick={() => void loadCurrentSubscription()} className="font-semibold underline hover:no-underline">
                Try again
              </button>
            </p>
          ) : currentSubscription ? (
            <BillingDashboard subscription={currentSubscription} onSeePlans={() => undefined} />
          ) : (
            <div className="bg-white dark:bg-gray-800 rounded-lg border border-gray-200 dark:border-gray-700 p-6">
              <h2 className="text-2xl font-bold text-gray-900 dark:text-white mb-4">No plan</h2>
              <p className="text-gray-700 dark:text-gray-300">
                This account has no plan, so your ledger is read-only. Everything can still be read and
                exported, and nothing has been deleted.
              </p>
              <p className="text-gray-600 dark:text-gray-400 text-sm mt-4">{NOT_SOLD_HERE}</p>
            </div>
          )}
        </div>
      </div>
    );
  }

  const renderContent = () => {
    switch (currentView) {
      case 'plans':
        return (
          <>
            <PricingPlans
              currentTier={getCurrentTier()}
              onSelectPlan={handleSelectPlan}
              trialDaysLeft={trialLeft} complimentary={complimentary}
            />
          </>
        );

      case 'billing':
        return (
          currentSubscription ? (
            <BillingDashboard
              subscription={currentSubscription}
              onSeePlans={() => {
                setCurrentView('plans');
                // The thank-you belongs to the arrival. Left standing over
                // the plans it reads as a reply to choosing one of them.
                setCheckoutReturn((held) => (held === 'arrived' ? 'none' : held));
              }}
            />
          ) : (
            // No plan is held, so there is no billing to show: the plans are
            // the honest answer, never a made-up "free plan" panel.
            <PricingPlans
              currentTier={getCurrentTier()}
              onSelectPlan={handleSelectPlan}
              trialDaysLeft={trialLeft} complimentary={complimentary}
            />
          )
        );

      default:
        return <PricingPlans currentTier={getCurrentTier()} onSelectPlan={handleSelectPlan} trialDaysLeft={trialLeft} complimentary={complimentary} />;
    }
  };

  return (
    <div className={`min-h-screen bg-gray-50 dark:bg-gray-900 ${className}`}>
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
        {/* The plans carry their own heading. */}
        {currentView === 'billing' && (
          <div className="mb-8">
            <h1 className="text-3xl font-bold text-gray-900 dark:text-white">Your plan</h1>
          </div>
        )}

        {/* A FAILED CHECK IS NOT A FREE PLAN (owner, 28 Aug: "what it says
            there is not true"). The consequence first, then the remedy —
            and never a tier claimed on the back of a request that failed. */}
        {error && (
          <div className="bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 rounded-lg p-4 mb-6">
            <p className="text-red-800 dark:text-red-200">
              Your plan could not be checked just now. Nothing has changed about your subscription.
            </p>
            <button
              type="button"
              onClick={() => void loadCurrentSubscription()}
              className="text-red-600 dark:text-red-400 underline text-sm mt-1 hover:no-underline"
            >
              Try again
            </button>
          </div>
        )}

        {checkoutProblem && (
          <div role="alert" className="bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 rounded-lg p-4 mb-6">
            <p className="text-red-800 dark:text-red-200">{checkoutProblem}</p>
          </div>
        )}

        {checkoutReturn === 'arriving' && (
          <div role="status" className="bg-gray-100 dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-lg p-4 mb-6">
            <p className="text-gray-800 dark:text-gray-200">
              Thank you. Your payment is with Stripe and your plan is being set up. This usually takes a few seconds.
            </p>
          </div>
        )}
        {checkoutReturn === 'arrived' && (
          <div role="status" className="bg-green-50 dark:bg-green-900/20 border border-green-200 dark:border-green-800 rounded-lg p-4 mb-6">
            <p className="text-green-800 dark:text-green-200">
              Your {StripeService.getPlanByTier(currentSubscription?.tier ?? currentSubscription?.plan ?? 'free')?.name ?? 'plan'} plan is active. Thank you.
            </p>
          </div>
        )}
        {checkoutReturn === 'not_yet' && (
          <div role="status" className="bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-800 rounded-lg p-4 mb-6">
            <p className="text-amber-900 dark:text-amber-200">
              Your plan has not appeared yet. If you paid, it is on its way and nothing more is needed:
              reload this page in a minute. Do not pay again.
            </p>
          </div>
        )}

        {/* No plans to buy under a check that failed: the reader may hold one. */}
        {!error && renderContent()}
      </div>
    </div>
  );
}
