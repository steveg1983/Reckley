/**
 * BillingDashboard: what plan this account holds, and how it is held.
 *
 * THREE WAYS TO HOLD A PLAN, AND THE PAGE SAYS WHICH (29 Nov 2026). The page
 * used to fetch the plan a second time without a sign-in token, get nothing
 * back, and tell a complimentary Pro account "You're currently on the free
 * plan" beside a button to upgrade. It now draws the one record its parent
 * already loaded.
 *
 *  - BOUGHT: a Stripe subscription. Card, invoices and cancelling all live in
 *    Stripe's own billing portal, so there is one button to it and nothing
 *    here pretends to do those jobs.
 *  - COMPLIMENTARY: active, with no Stripe subscription. Nothing to pay and
 *    nothing to renew, so no billing button at all.
 *  - THE SIGN-UP TRIAL: thirty days of Pro with no card. It ends by itself;
 *    the only thing to do is choose a plan.
 */

import React, { useState } from 'react';
import { useAuth } from '@clerk/clerk-react';
import StripeService from '../../services/stripeService';
import type { UserSubscription } from '../../types/subscription';
import { formatDate } from '../../utils/dateFormatter';
import { isAppTrial, trialDaysLeft } from '../../utils/subscriptionLive';
import { formatCount } from '../../utils/localeFormat';
import { NOT_SOLD_HERE, plansAreSoldHere } from '../../utils/plansOnSale';
import { AlertTriangleIcon, LinkIcon } from '../icons';

interface BillingDashboardProps {
  subscription: UserSubscription;
  onSeePlans: () => void;
  className?: string;
}

const LONG_DATE: Intl.DateTimeFormatOptions = { year: 'numeric', month: 'long', day: 'numeric' };

export default function BillingDashboard({
  subscription,
  onSeePlans,
  className = ''
}: BillingDashboardProps): React.JSX.Element {
  const { getToken } = useAuth();
  const [portalError, setPortalError] = useState<string | null>(null);
  const [isOpening, setIsOpening] = useState(false);

  const planName = StripeService.getPlanByTier(subscription.tier ?? subscription.plan)?.name ?? 'Your plan';
  const facts = {
    status: subscription.status,
    stripeSubscriptionId: subscription.stripeSubscriptionId,
    trialEnd: subscription.trialEnd
  };
  const onTrial = isAppTrial(facts);
  const bought = Boolean(subscription.stripeSubscriptionId);
  // The iPhone app says what is held and offers nothing (utils/plansOnSale).
  const sold = plansAreSoldHere();
  const periodEnd = subscription.currentPeriodEnd ? formatDate(subscription.currentPeriodEnd, LONG_DATE) : null;

  const handleManageBilling = async (): Promise<void> => {
    setPortalError(null);
    setIsOpening(true);
    try {
      const token = await getToken();
      if (!token) {
        setPortalError('You have been signed out, so billing could not be opened. Sign in again and retry.');
        return;
      }
      const portalUrl = await StripeService.createPortalSession(token);
      // The same tab. A window opened after an await is one Safari's pop-up
      // blocker refuses without a word, and the portal returns here anyway.
      window.location.assign(portalUrl);
    } catch (err) {
      console.error('Error creating portal session:', err);
      setPortalError('Billing could not be opened just now. Nothing about your plan has changed. Try again.');
    } finally {
      setIsOpening(false);
    }
  };

  const renderHowHeld = (): React.JSX.Element => {
    if (onTrial) {
      const days = trialDaysLeft(subscription.trialEnd, new Date());
      return (
        <>
          <p className="text-gray-700 dark:text-gray-300">
            Free trial, with {formatCount(days)} {days === 1 ? 'day' : 'days'} left
            {subscription.trialEnd ? ` (it ends on ${formatDate(subscription.trialEnd, LONG_DATE)})` : ''}.
            No card is held and nothing will be charged.
          </p>
          <p className="text-gray-600 dark:text-gray-400 text-sm mt-2">
            Nothing is deleted when it ends.{sold ? ' Choose a plan at any time to carry on with it.' : ''}
          </p>
        </>
      );
    }

    if (!bought) {
      return (
        <p className="text-gray-700 dark:text-gray-300">
          Complimentary. There is nothing to pay and nothing to renew.
        </p>
      );
    }

    if (subscription.status === 'past_due') {
      return (
        <div className="flex items-start gap-3 bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 rounded-lg p-4">
          <AlertTriangleIcon size={20} className="text-red-600 dark:text-red-400 flex-shrink-0 mt-0.5" />
          <p className="text-red-800 dark:text-red-200 text-sm">
            Your last payment did not go through, so this plan will end unless it is paid.
            {sold ? ' Open billing to update your card.' : ''}
          </p>
        </div>
      );
    }

    if (subscription.cancelAtPeriodEnd) {
      return (
        <p className="text-gray-700 dark:text-gray-300">
          Cancelled. {periodEnd ? `You keep the plan until ${periodEnd}.` : 'You keep the plan until the end of the period you have paid for.'}{' '}
          Nothing is deleted when it ends.
        </p>
      );
    }

    // A change booked in billing happens at the end of the paid period, and
    // the plan does not simply renew: until 27 Dec 2026 this page said it did.
    const change = subscription.scheduledChange;
    if (change) {
      const day = formatDate(change.at, LONG_DATE);
      const billed = change.interval === 'year' ? 'billed yearly' : 'billed monthly';
      const nextName = StripeService.getPlanByTier(change.tier)?.name ?? 'another plan';
      return (
        <p className="text-gray-700 dark:text-gray-300">
          {change.tier === (subscription.tier ?? subscription.plan)
            ? `Stays on ${planName}, ${billed} from ${day}.`
            : `Changes to ${nextName}, ${billed}, on ${day}. You keep ${planName} until then.`}
        </p>
      );
    }

    if (change === undefined) {
      return (
        <p className="text-gray-700 dark:text-gray-300">
          {periodEnd ? `Paid until ${periodEnd}. ` : ''}
          What happens next could not be checked just now.{sold ? ' Billing shows it.' : ''}
        </p>
      );
    }

    return (
      <p className="text-gray-700 dark:text-gray-300">
        {periodEnd ? `Renews on ${periodEnd}.` : 'Renews automatically.'}
      </p>
    );
  };

  return (
    <div className={`bg-white dark:bg-gray-800 rounded-lg border border-gray-200 dark:border-gray-700 p-6 ${className}`}>
      <h2 className="text-2xl font-bold text-gray-900 dark:text-white mb-4">{planName}</h2>

      {renderHowHeld()}

      {portalError && (
        <p role="alert" className="text-red-700 dark:text-red-300 text-sm mt-4">
          {portalError}
        </p>
      )}

      {!sold && (
        <p className="text-gray-600 dark:text-gray-400 text-sm mt-4">{NOT_SOLD_HERE}</p>
      )}

      {sold && (
      <div className="flex flex-wrap gap-3 mt-6">
        {bought && (
          <button
            type="button"
            onClick={handleManageBilling}
            disabled={isOpening}
            className="flex items-center gap-2 px-4 py-2 bg-[#1a2332] text-white rounded-lg hover:bg-[#2d3a4d] transition-colors disabled:opacity-50"
          >
            Manage billing
            <LinkIcon size={14} />
          </button>
        )}
        <button
          type="button"
          onClick={onSeePlans}
          className="px-4 py-2 bg-gray-100 dark:bg-gray-700 text-gray-700 dark:text-gray-200 rounded-lg hover:bg-gray-200 dark:hover:bg-gray-600 transition-colors"
        >
          {onTrial ? 'Choose a plan' : 'See the plans'}
        </button>
      </div>
      )}

      {sold && bought && (
        <p className="text-gray-600 dark:text-gray-400 text-sm mt-4">
          Your card, your invoices and cancelling are all in billing, which opens with Stripe and brings you back here.
        </p>
      )}
    </div>
  );
}
