/**
 * `@chrome`, in a browser: the furniture as it has always been.
 *
 * The cloud half of the seam `editions/chrome.ts` declares, and the twin of
 * `desktop/editions/chrome.tsx`. Typed re-bindings and small wrappers, with no
 * logic beyond that, for `services/port/index.ts`'s reason: the CHOICE is the
 * file.
 *
 * ── THE ANNOTATIONS ARE THE CHECK ───────────────────────────────────────────
 *
 * `editions/chrome.ts` declares the props Layout may pass; the components are
 * the real ones. Each `const X: ChromeY = Z` is therefore the compiler being
 * asked whether the shipped component still answers what the frame is written
 * to give it — which is the question a second frame would never have been asked.
 */

import { UserButton } from '@clerk/clerk-react';
import AskAssistant from '../../components/assistant/AskAssistant';
import DemoModeIndicator from '../../components/DemoModeIndicator';
import AccountBanner from '../../components/NewFeedbackBanner';
import { isDemoMode } from '../../utils/demoMode';
import { MobileBreadcrumb as MobileBreadcrumbComponent } from '../../components/layout/Breadcrumbs';
import { RealtimeStatusDot } from '../../components/RealtimeStatusIndicator';
import { useAutoBankSync } from '../../hooks/useAutoBankSync';
import { usePhonePushRegistration } from '../../hooks/usePhonePushRegistration';
import type {
  ChromeHasBankFeeds,
  ChromeKeepsAttachments,
  ChromeHasHostedPages,
  ChromeHasLivePrices,
  ChromeLedgerIsAFile,
  ChromeOrnament
} from '../chrome';

// The contract's types, from the same specifier as its values.
// `editions/__tests__/editionAliases.test.ts` requires both halves to answer
// for the same list.
export type {
  ChromeHasBankFeeds,
  ChromeOrnament
} from '../chrome';

/**
 * The signed-in person, and the menu that signs them out. Clerk's own button,
 * with the appearance this app gives it — which used to be written twice in
 * Layout, once for the desktop header and once for the phone's.
 */
export const IdentityMenu: ChromeOrnament = () => (
  <UserButton
    afterSignOutUrl="/"
    appearance={{
      elements: {
        avatarBox: 'w-8 h-8',
        userButtonPopoverCard: 'shadow-xl',
        userButtonPopoverActions: 'mt-2'
      }
    }}
  />
);

/**
 * The scheduled bank-feed refresh, as a component that draws nothing.
 *
 * A component rather than the hook itself so that every member of this seam is
 * one kind of thing — see `ChromeOrnament`. The hook is unchanged and still
 * lives in `hooks/useAutoBankSync.ts`.
 */
export const BackgroundWork: ChromeOrnament = () => {
  useAutoBankSync();
  // …and the phone's push registration, which is background work of the
  // same kind: a server-side fact (a token) kept current from the frame.
  usePhonePushRegistration();
  return null;
};

/** The yellow "demo mode" banner, and the height it publishes. */
/**
 * The one strip above the header. Demo mode has it when demo mode is on (a
 * demo has no plan to end); otherwise it is where an account whose plan has
 * ended is told its ledger is read-only, where one whose payment failed is told
 * the plan will end, or, failing both, where the owner is told that feedback is
 * waiting (components/NewFeedbackBanner). Never two: the layout offsets by one
 * banner's height.
 */
export const DemoBanner: ChromeOrnament = () => (isDemoMode() ? <DemoModeIndicator /> : <AccountBanner />);

/** The phone's back link, which names the account when the path is one. */
export const MobileBreadcrumb: ChromeOrnament = MobileBreadcrumbComponent;

/**
 * The in-app assistant's button and panel (14 Nov 2026). It draws nothing
 * unless the server says Ask is switched on for this account.
 */
export const AskButton: ChromeOrnament = AskAssistant;

/** Whether this tab is hearing about changes made somewhere else. */
export const RealtimeDot: ChromeOrnament = RealtimeStatusDot;

/* The offline-queue pair (OfflineQueueIndicator, OfflineQuickAdd) left this
   contract on 1 Sep 2026: no write path ever fed the queue they fronted, so
   both editions were answering a question nobody asked. */

/** The cloud has the server, the tokens and the cron — see editions/chrome.ts. */
export const CHROME_HAS_BANK_FEEDS: ChromeHasBankFeeds = true;

/** This site's own server fetches them. */
export const CHROME_HAS_LIVE_PRICES: ChromeHasLivePrices = true;

/** What's new and the feedback form are pages of this site. */
export const CHROME_HAS_HOSTED_PAGES: ChromeHasHostedPages = true;

/** Attachments are kept in the account's storage; /documents lists them. */
export const CHROME_KEEPS_ATTACHMENTS: ChromeKeepsAttachments = 'account';

/** An account on the server, or a browser's own store. */
export const CHROME_LEDGER_IS_A_FILE: ChromeLedgerIsAFile = false;
