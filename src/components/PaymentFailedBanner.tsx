import React, { useRef } from 'react';
import { useTopBannerHeight } from '../hooks/useTopBannerHeight';
import { sidePadding } from './layout/chromeOffsets';
import { usePaymentFailed } from '../hooks/useHoldsPro';
import { plansAreSoldHere } from '../utils/plansOnSale';

/**
 * The strip above the header for an account whose last payment did not go
 * through (owner, 27 Dec 2026).
 *
 * The plan is still held while Stripe tries the card again, so nothing else in
 * the app looks any different, and the warning used to be on the Subscription
 * page alone. Stripe writes to the customer too; somebody who missed that
 * email would first have learned of it when the ledger went read-only.
 *
 * The consequence, then the remedy. Drawn only when the server has SAID the
 * payment failed, never because the plan could not be read.
 */
export default function PaymentFailedBanner(): React.JSX.Element | null {
  const bannerRef = useRef<HTMLDivElement>(null);
  const showing = usePaymentFailed();

  useTopBannerHeight(bannerRef, showing);

  if (!showing) {
    return null;
  }

  return (
    <div
      ref={bannerRef}
      role="status"
      style={{ paddingTop: 'calc(var(--wt-status-bar-inset, 0px) + 0.5rem)', ...sidePadding('1rem') }}
      className="fixed top-0 left-0 right-0 z-30 bg-secondary text-white border-l-[3px] border-accent text-center py-2"
    >
      <span className="text-sm">
        Your last payment did not go through. Your plan will end, and your ledger will become read-only, unless it
        is paid.
      </span>
      {/* The iPhone app says the consequence and offers nothing (utils/plansOnSale). */}
      {plansAreSoldHere() && (
        <a href="/subscription" className="ml-3 text-sm font-semibold underline hover:no-underline">
          Update your card
        </a>
      )}
    </div>
  );
}
