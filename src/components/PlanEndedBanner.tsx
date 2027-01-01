import React, { useRef } from 'react';
import { useTopBannerHeight } from '../hooks/useTopBannerHeight';
import { sidePadding } from './layout/chromeOffsets';
import { useHoldsPlan } from '../hooks/useHoldsPro';
import { plansAreSoldHere } from '../utils/plansOnSale';

/**
 * The strip above the header for an account whose plan has ended.
 *
 * AN ACCOUNT WITH NO PLAN IS READ-ONLY (owner, 30 Nov 2026). The database
 * refuses its writes (20261130120000); this is what stops that refusal being
 * the first a person hears of it. It says the consequence, that nothing is
 * lost, and the way out, in that order.
 *
 * Shown only when the plan is KNOWN to be none. While the plan is loading, or
 * could not be read, nothing is drawn: a banner telling a paying customer
 * their plan had ended because a request was slow would be the app inventing
 * the one thing it must not get wrong.
 *
 * It takes the demo banner's strip and publishes its own height the same way
 * (useTopBannerHeight), so the headers move down to clear it and nothing is
 * covered. Navy like the rest of the chrome: it is status, not an alarm.
 */
export default function PlanEndedBanner(): React.JSX.Element | null {
  const bannerRef = useRef<HTMLDivElement>(null);
  const readOnly = useHoldsPlan() === false;

  useTopBannerHeight(bannerRef, readOnly);

  if (!readOnly) {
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
        Your plan has ended, so your ledger is read-only. Everything can still be read and exported, and
        nothing has been deleted.
      </span>
      {/* The iPhone app says the consequence and offers nothing (utils/plansOnSale). */}
      {plansAreSoldHere() && (
        <a href="/subscription" className="ml-3 text-sm font-semibold underline hover:no-underline">
          Choose a plan
        </a>
      )}
    </div>
  );
}
