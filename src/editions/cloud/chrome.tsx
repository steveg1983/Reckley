/**
 * `@chrome`, in a browser: the furniture as it has always been.
 *
 * The cloud half of the seam `editions/chrome.ts` declares, and the twin of
 * `desktop/editions/chrome.tsx`. Eight members: six typed re-bindings, one lazy
 * import and one three-line wrapper — no logic beyond that, for
 * `services/port/index.ts`'s reason: the CHOICE is the file.
 *
 * ── EVERY LINE HERE IS A LINE THAT USED TO BE IN Layout ─────────────────────
 *
 * Including the lazy one. `AddTransactionModal` was declared at the top of
 * `Layout.tsx` as `lazyWithRecovery(() => import('./AddTransactionModal'))` and
 * the declaration moved here whole, chunk and all, because a dynamic import is
 * an import: leaving it in Layout would have left `AppContextSupabase` reachable
 * from the frame in the one way that looks like it is not there.
 *
 * ── THE ANNOTATIONS ARE THE CHECK ───────────────────────────────────────────
 *
 * `editions/chrome.ts` declares the props Layout may pass; the components are
 * the real ones. Each `const X: ChromeY = Z` is therefore the compiler being
 * asked whether the shipped component still answers what the frame is written
 * to give it — which is the question a second frame would never have been asked.
 */

import { lazyWithRecovery } from '../../utils/lazyWithRecovery';
import { UserButton } from '@clerk/clerk-react';
import AskAssistant from '../../components/assistant/AskAssistant';
import DemoModeIndicator from '../../components/DemoModeIndicator';
import AccountBanner from '../../components/NewFeedbackBanner';
import { isDemoMode } from '../../utils/demoMode';
import EnhancedNotificationBell from '../../components/EnhancedNotificationBell';
import GlobalSearchComponent from '../../components/GlobalSearch';
import { MobileBreadcrumb as MobileBreadcrumbComponent } from '../../components/layout/Breadcrumbs';
import { RealtimeStatusDot } from '../../components/RealtimeStatusIndicator';
import { useAutoBankSync } from '../../hooks/useAutoBankSync';
import { usePhonePushRegistration } from '../../hooks/usePhonePushRegistration';
import type {
  ChromeHasBankFeeds,
  ChromeHasAttachments,
  ChromeHasHostedPages,
  ChromeHasBulkHoldings,
  ChromeHasLivePrices,
  ChromeGlobalSearch,
  ChromeOrnament,
  ChromeQuickAddTransaction
} from '../chrome';

// ONE SPECIFIER, VALUES AND TYPES TOGETHER — the rule `services/port/index.ts`
// states for `@data`. Layout holds a `useRef<GlobalSearchHandle>`, and a frame
// that had to import its furniture from one door and the shape of that
// furniture from another would be a frame that knows there are two editions.
// `editions/__tests__/editionAliases.test.ts` requires both halves to answer
// for the same list.
export type {
  ChromeHasBankFeeds,
  ChromeGlobalSearch,
  ChromeOrnament,
  ChromeQuickAddTransaction,
  GlobalSearchHandle,
  GlobalSearchProps,
  QuickAddTransactionProps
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

/** The bell, and the count on it. */
export const NotificationBell: ChromeOrnament = EnhancedNotificationBell;

/**
 * The in-app assistant's button and panel (14 Nov 2026). It draws nothing
 * unless the server says Ask is switched on for this account.
 */
export const AskButton: ChromeOrnament = AskAssistant;

/** Whether this tab is hearing about changes made somewhere else. */
export const RealtimeDot: ChromeOrnament = RealtimeStatusDot;

/** The search box in the header, and its twin in the phone's drop-down. */
export const GlobalSearch: ChromeGlobalSearch = GlobalSearchComponent;

/** Alt+N, the phone's `+`, and `?action=add-transaction` on any page. */
export const QuickAddTransaction: ChromeQuickAddTransaction = lazyWithRecovery(
  () => import('../../components/AddTransactionModal')
);

/* The offline-queue pair (OfflineQueueIndicator, OfflineQuickAdd) left this
   contract on 1 Sep 2026: no write path ever fed the queue they fronted, so
   both editions were answering a question nobody asked. */

/** The cloud has the server, the tokens and the cron — see editions/chrome.ts. */
export const CHROME_HAS_BANK_FEEDS: ChromeHasBankFeeds = true;

/** Its own chunk here, downloaded only by somebody who opens it. */
export const CHROME_HAS_BULK_HOLDINGS: ChromeHasBulkHoldings = true;

/** This site's own server fetches them. */
export const CHROME_HAS_LIVE_PRICES: ChromeHasLivePrices = true;

/** What's new and the feedback form are pages of this site. */
export const CHROME_HAS_HOSTED_PAGES: ChromeHasHostedPages = true;

/** Attachments are kept in the account's storage; /documents lists them. */
export const CHROME_HAS_ATTACHMENTS: ChromeHasAttachments = true;
