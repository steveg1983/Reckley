/**
 * The two paid plans, side by side (owner's ruling, 29 Nov 2026).
 *
 * Monthly only, for now: a yearly price appears here in the same change that
 * makes checkout charge it. The toggle that stood here before invented a
 * yearly figure in the browser while checkout still billed monthly. The free
 * trial is in the same position: it is said here when checkout creates one.
 */

import React, { useState, useCallback } from 'react';
import StripeService from '../../services/stripeService';
import type { SubscriptionPlan, SubscriptionProduct } from '../../types/subscription';
import { 
  CheckIcon, 
  StarIcon, 
  CreditCardIcon,
  ArrowRightIcon
} from '../icons';
import { useCurrencyDecimal } from '../../hooks/useCurrencyDecimal';
import { toDecimal } from '../../utils/decimal';

interface PricingPlansProps {
  currentTier?: SubscriptionPlan;
  onSelectPlan: (plan: SubscriptionProduct) => Promise<void> | void;
  className?: string;
}

export default function PricingPlans({ 
  currentTier = 'free', 
  onSelectPlan, 
  className = '' 
}: PricingPlansProps): React.JSX.Element {
  const [loadingPlan, setLoadingPlan] = useState<string | null>(null);

  // 'free' is the state of an account with no plan, never an offer.
  const displayPlans = StripeService.getSubscriptionPlans().filter(p => p.tier !== 'free');
  const { formatCurrency, displayCurrency } = useCurrencyDecimal();

  const getCurrencyCode = useCallback(
    (planCurrency?: string) => (planCurrency ?? displayCurrency).toUpperCase(),
    [displayCurrency]
  );

  const handleSelectPlan = async (plan: SubscriptionProduct) => {
    if (plan.tier === currentTier) return;
    if (plan.tier === 'free') return; // Free plan doesn't need payment

    setLoadingPlan(plan.id);
    try {
      await onSelectPlan(plan);
    } catch (error) {
      console.error('Error selecting plan:', error);
    } finally {
      setLoadingPlan(null);
    }
  };

  const getPlanButtonText = (plan: SubscriptionProduct) => {
    if (plan.tier === currentTier) {
      return 'Current Plan';
    }

    const isUpgrade = StripeService.isUpgrade(currentTier, plan.tier);
    return isUpgrade ? 'Upgrade' : 'Change Plan';
  };

  const getPlanButtonStyle = (plan: SubscriptionProduct) => {
    if (plan.tier === currentTier) {
      return 'bg-gray-100 text-gray-500 cursor-not-allowed';
    }
    
    if (plan.isPopular) {
      // The recommended plan's button is a PRIMARY ACTION, and the app has one
      // fill for that on both grounds — the gradient was decoration standing in
      // for it (stock-blue ruling, 28 Aug 2026).
      return 'bg-primary-action text-on-primary-action hover:bg-primary-action-hover';
    }
    
    return 'bg-white text-gray-900 border border-gray-300 hover:bg-gray-50';
  };

  const formatPlanPrice = (plan: SubscriptionProduct) =>
    formatCurrency(toDecimal(plan.price), getCurrencyCode(plan.currency));

  return (
    <div className={`max-w-7xl mx-auto ${className}`}>
      {/* Header */}
      <div className="text-center mb-12">
        <h2 className="text-3xl font-bold text-gray-900 dark:text-white mb-4">
          Choose Your Plan
        </h2>
        <p className="text-lg text-gray-600 dark:text-gray-400">
          Both plans carry every update to the app. Pro adds your banks.
        </p>
      </div>

      {/* Plans Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-8 lg:gap-12 max-w-4xl mx-auto">
        {displayPlans.map((plan) => (
          <div
            key={plan.id}
            className={`relative rounded-2xl border-2 transition-all duration-200 ${
              plan.isPopular
                /* The recommended plan is a SELECTED state, and takes the
                   selection token index.css remaps to #94a3b8 on dark
                   (stock-blue ruling, 28 Aug 2026). */
                ? 'border-primary bg-primary/10 dark:bg-gray-700/50 scale-105'
                : 'border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800'
            } ${plan.tier === currentTier ? 'ring-2 ring-green-500' : ''}`}
          >
            {/* Popular Badge */}
            {plan.isPopular && (
              <div className="absolute -top-4 left-1/2 transform -translate-x-1/2">
                {/* THE ONE CHIP IN THE APP THAT NEEDS A BORDER. The neutral
                    chip's #f1f3f7 fill is designed to sit on a white card,
                    where it reads; this pill floats at -top-4 over the page
                    ground (#f8f9fb), against which the same fill measures
                    ~1.05:1 and the pill's SHAPE all but disappears. The letters
                    are unaffected (6.82:1) — it is the badge that stops looking
                    like a badge. A border restores the outline without
                    reintroducing a hue. */}
                <div className="bg-[#f1f3f7] text-[#475569] border border-[#e2e6ed] dark:bg-gray-700 dark:text-gray-200 dark:border-gray-600 px-4 py-1 rounded-full text-sm font-medium flex items-center gap-1">
                  <StarIcon size={14} />
                  Recommended
                </div>
              </div>
            )}

            {/* Current Plan Badge */}
            {plan.tier === currentTier && (
              <div className="absolute -top-4 right-4">
                <div className="bg-green-500 text-white px-3 py-1 rounded-full text-sm font-medium flex items-center gap-1">
                  <CheckIcon size={14} />
                  Current
                </div>
              </div>
            )}

            <div className="p-8">
              {/* Plan Header */}
              <div className="text-center mb-8">
                <h3 className="text-2xl font-bold text-gray-900 dark:text-white mb-2">
                  {plan.name}
                </h3>
                <p className="text-gray-600 dark:text-gray-400 mb-6">
                  {plan.description}
                </p>

                {/* Price */}
                <div className="mb-6">
                  <div className="text-4xl font-bold text-gray-900 dark:text-white">
                    {formatPlanPrice(plan)}
                    <span className="text-lg font-normal text-gray-600 dark:text-gray-400">/month</span>
                  </div>
                </div>

                {/* Action Button */}
                <button
                  onClick={() => handleSelectPlan(plan)}
                  disabled={plan.tier === currentTier || loadingPlan === plan.id}
                  className={`w-full py-3 px-6 rounded-lg font-medium transition-all duration-200 flex items-center justify-center gap-2 ${getPlanButtonStyle(plan)}`}
                >
                  {loadingPlan === plan.id ? (
                    <>
                      <div className="w-4 h-4 border-2 border-current border-t-transparent rounded-full animate-spin" />
                      Processing...
                    </>
                  ) : (
                    <>
                      {plan.tier !== currentTier && <CreditCardIcon size={16} />}
                      {getPlanButtonText(plan)}
                      {plan.tier !== currentTier && <ArrowRightIcon size={16} />}
                    </>
                  )}
                </button>
              </div>

              {/* Features List */}
              <div className="space-y-4">
                <h4 className="font-semibold text-gray-900 dark:text-white text-center">
                  What's included:
                </h4>
                <ul className="space-y-3">
                  {plan.features.map((feature, index) => (
                    <li key={`${plan.id}-feature-${index}`} className="flex items-start gap-3">
                      <CheckIcon size={16} className="text-green-500 mt-0.5 flex-shrink-0" />
                      <span className="text-gray-700 dark:text-gray-300 text-sm">
                        {feature}
                      </span>
                    </li>
                  ))}
                </ul>

              </div>
            </div>
          </div>
        ))}
      </div>

      <div className="mt-12 flex flex-wrap justify-center gap-6 text-sm text-gray-600 dark:text-gray-400">
        <div className="flex items-center gap-2">
          <CheckIcon size={16} className="text-green-500" />
          Cancel any time
        </div>
        <div className="flex items-center gap-2">
          <CheckIcon size={16} className="text-green-500" />
          Payments handled by Stripe
        </div>
        <div className="flex items-center gap-2">
          <CheckIcon size={16} className="text-green-500" />
          Export your data at any time
        </div>
      </div>
    </div>
  );
}
