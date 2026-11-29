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
import StripeService from '../../services/stripeService';
import PricingPlans, { type BillingChoice } from './PricingPlans';
import BillingDashboard from './BillingDashboard';
import type { SubscriptionPlan, SubscriptionProduct, UserSubscription } from '../../types/subscription';
import { ArrowLeftIcon, CheckCircleIcon } from '../icons';
import { isAppTrial, trialDaysLeft, type SubscriptionFacts } from '../../utils/subscriptionLive';

const trialFactsOf = (subscription: UserSubscription): SubscriptionFacts => ({
  status: subscription.status,
  stripeSubscriptionId: subscription.stripeSubscriptionId,
  trialEnd: subscription.trialEnd
});

type ViewMode = 'plans' | 'billing' | 'success';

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
  const [selectedPlan, setSelectedPlan] = useState<SubscriptionProduct | null>(null);
  const [currentSubscription, setCurrentSubscription] = useState<UserSubscription | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadCurrentSubscription = useCallback(async (token?: string) => {
    setIsLoading(true);
    setError(null);
    
    try {
      if (!token) {
        console.warn('No auth token available');
        setIsLoading(false);
        return;
      }
      
      const subscription = await StripeService.getCurrentSubscription(token);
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
  }, [defaultView]);

  useEffect(() => {
    const getSessionToken = async () => {
      if (isSignedIn && session) {
        try {
          // Get the Clerk session token
          const token = await session.getToken();
          if (token) {
            loadCurrentSubscription(token);
          } else {
            setIsLoading(false);
          }
        } catch (err) {
          console.error('Error getting auth token:', err);
          setIsLoading(false);
        }
      } else {
        setIsLoading(false);
      }
    };
    
    getSessionToken();
  }, [isSignedIn, session, loadCurrentSubscription]);

  const handleSelectPlan = async (plan: SubscriptionProduct, interval: BillingChoice = 'month') => {
    setSelectedPlan(plan);
    
    if (plan.tier === 'free') {
      // Handle free plan selection (downgrade)
      if (currentSubscription) {
        try {
          // TODO: Implement cancellation with token
          setError('Downgrade functionality coming soon');
        } catch (err) {
          console.error('Error downgrading to free:', err);
          setError('Failed to downgrade subscription');
        }
      }
      return;
    }

    // For paid plans, redirect to Stripe Checkout
    try {
      if (!session) {
        setError('Authentication required. Please sign in again.');
        return;
      }
      
      setIsLoading(true);
      const token = await session.getToken();
      if (!token) {
        setError('Failed to get authentication token');
        setIsLoading(false);
        return;
      }
      
      const { url } = await StripeService.createCheckoutSession(
        plan.tier as 'premium' | 'pro',
        token,
        interval
      );
      
      if (url) {
        // Redirect to Stripe Checkout
        window.location.href = url;
      } else {
        setError('Failed to create checkout session');
      }
    } catch (err) {
      console.error('Error creating checkout:', err);
      setError('Failed to start checkout process');
    } finally {
      setIsLoading(false);
    }
  };

  const handleBackToPricing = () => {
    setCurrentView('plans');
    setSelectedPlan(null);
    setError(null);
  };

  const handleGoToBilling = () => {
    setCurrentView('billing');
    setSelectedPlan(null);
  };

  const onTrial = currentSubscription !== null && isAppTrial(trialFactsOf(currentSubscription));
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

  if (!isSignedIn) {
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

  const renderHeader = () => {
    const titles = {
      plans: 'Choose Your Plan',
      billing: 'Billing & Subscription',
      success: `Welcome to ${selectedPlan?.name ?? 'your plan'}`
    };

    return (
      <div className="mb-8">
        {currentView === 'success' && (
          <button
            onClick={handleBackToPricing}
            className="flex items-center gap-2 text-primary hover:text-secondary mb-4"
          >
            <ArrowLeftIcon size={16} />
            Back to Plans
          </button>
        )}
        
        <h1 className="text-3xl font-bold text-gray-900 dark:text-white">
          {titles[currentView]}
        </h1>
        
        {currentView === 'billing' && (
          <div className="flex items-center justify-between mt-4">
            <p className="text-gray-600 dark:text-gray-400">
              Current plan: <span className="font-medium">{getCurrentTier()}</span>
              {/* A COMPED PLAN SAYS SO. The owner's own row is tier 'pro',
                  status 'active', with no Stripe subscription and no period
                  end (28 Aug) — there is nothing to renew and no card to
                  manage, and a page implying either would be inventing a
                  billing relationship that does not exist. */}
              {currentSubscription && !currentSubscription.stripeSubscriptionId && (
                <span className="ml-2 text-sm">— complimentary, with nothing to pay</span>
              )}
            </p>
            <div className="flex items-center gap-4">
              <button
                onClick={() => setCurrentView('plans')}
                className="text-primary hover:text-secondary"
              >
                Change Plan
              </button>
            </div>
          </div>
        )}
      </div>
    );
  };

  const renderContent = () => {
    switch (currentView) {
      case 'plans':
        return (
          <>
            <PricingPlans
              currentTier={getCurrentTier()}
              onSelectPlan={handleSelectPlan}
              trialDaysLeft={trialLeft}
            />
          </>
        );

      case 'billing':
        return (
          <div className="space-y-6">
            <BillingDashboard />
          </div>
        );

      case 'success':
        return (
          <div className="max-w-2xl mx-auto text-center py-12">
            {/* An activated subscription is a SUCCESS, and the app has a token
                for that — the same green disc a finished import wears
                (stock-blue ruling, 28 Aug 2026). */}
            <div className="w-16 h-16 bg-green-100 dark:bg-green-900/30 rounded-full flex items-center justify-center mx-auto mb-6">
              <CheckCircleIcon size={32} className="text-green-700 dark:text-green-400" />
            </div>
            
            <h2 className="text-2xl font-bold text-gray-900 dark:text-white mb-4">
              Subscription Activated!
            </h2>
            
            <p className="text-gray-600 dark:text-gray-400 mb-8">
              {selectedPlan ? `Your ${selectedPlan.name} subscription is active.` : 'Your subscription is active.'}
            </p>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-8">
              <button
                onClick={() => window.location.href = '/dashboard'}
                className="px-6 py-3 bg-[#1a2332] text-white rounded-lg hover:bg-[#2d3a4d] transition-colors"
              >
                Go to Dashboard
              </button>
              
              <button
                onClick={handleGoToBilling}
                className="px-6 py-3 bg-gray-100 dark:bg-gray-800 text-gray-700 dark:text-gray-300 rounded-lg hover:bg-gray-200 dark:hover:bg-gray-700 transition-colors"
              >
                Manage Billing
              </button>
            </div>

          </div>
        );

      default:
        return <PricingPlans currentTier={getCurrentTier()} onSelectPlan={handleSelectPlan} trialDaysLeft={trialLeft} />;
    }
  };

  return (
    <div className={`min-h-screen bg-gray-50 dark:bg-gray-900 ${className}`}>
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
        {renderHeader()}
        
        {/* A FAILED CHECK IS NOT A FREE PLAN (owner, 28 Aug: "what it says
            there is not true"). The consequence first, then the remedy —
            and never a tier claimed on the back of a request that failed. */}
        {error && (
          <div className="bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 rounded-lg p-4 mb-6">
            <p className="text-red-800 dark:text-red-200">
              Your plan could not be checked just now, so what is shown below may not be your real
              plan. Nothing has changed about your subscription. Reload to try again.
            </p>
            <button
              onClick={() => setError(null)}
              className="text-red-600 dark:text-red-400 underline text-sm mt-1 hover:no-underline"
            >
              Dismiss
            </button>
          </div>
        )}

        {renderContent()}
      </div>
    </div>
  );
}
