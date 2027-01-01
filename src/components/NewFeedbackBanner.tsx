import React, { useRef } from 'react';
import { Link } from 'react-router-dom';
import { useTopBannerHeight } from '../hooks/useTopBannerHeight';
import PaymentFailedBanner from './PaymentFailedBanner';
import PlanEndedBanner from './PlanEndedBanner';
import { sidePadding } from './layout/chromeOffsets';
import { useHoldsPlan, usePaymentFailed } from '../hooks/useHoldsPro';
import { useNewFeedbackCount } from '../hooks/useNewFeedbackCount';
import { formatCount } from '../utils/localeFormat';

/**
 * The strip above the header that tells the OWNER there is feedback he has
 * not opened (owner, 1 Dec 2026).
 *
 * His phone is pushed when a message arrives, and he asked for this the
 * moment the first push did: a notification can be swiped away or never
 * seen, and the count in Settings is a page he has no reason to open. So the
 * app says it at the top of every screen until the messages are opened.
 *
 * It is drawn for one account and while at least one message is new. The
 * server decides which account (`api/feedback/inbox.ts`); for every other,
 * and with nothing new, it draws nothing and takes no room. Navy like the
 * rest of the chrome: it is status, not an alarm.
 */
export function NewFeedbackBanner(): React.JSX.Element | null {
  const bannerRef = useRef<HTMLDivElement>(null);
  const fresh = useNewFeedbackCount();
  const showing = fresh !== null && fresh > 0;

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
        {fresh === 1 ? '1 new feedback message.' : `${formatCount(fresh)} new feedback messages.`}
      </span>
      <Link to="/feedback-inbox" className="ml-3 text-sm font-semibold underline hover:no-underline">
        {fresh === 1 ? 'Read it' : 'Read them'}
      </Link>
    </div>
  );
}

/**
 * The strip for a signed-in account: that its plan has ended when it has,
 * that its last payment failed when it did, and otherwise, for the owner, that
 * feedback is waiting. One of them, never two, because the layout offsets by
 * one banner's height; and the plan comes first because a read-only ledger is
 * the thing a person must not be left to discover.
 */
export default function AccountBanner(): React.JSX.Element {
  const planEnded = useHoldsPlan() === false;
  const paymentFailed = usePaymentFailed();
  if (planEnded) return <PlanEndedBanner />;
  return paymentFailed ? <PaymentFailedBanner /> : <NewFeedbackBanner />;
}
