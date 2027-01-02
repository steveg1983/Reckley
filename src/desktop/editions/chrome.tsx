/**
 * `@chrome`, on a device: four permanent absences and one real answer.
 *
 * The device half of `editions/chrome.ts`, and the twin of
 * `editions/cloud/chrome.tsx`. What renders nothing here does so by decision.
 *
 * ── ABSENT BY DECISION (they will never be anything else) ───────────────────
 *
 *   BackgroundWork    a bank feed needs a server holding a consent.
 *                     `NEVER_ON_A_DESKTOP` says so about the whole region; this
 *                     is the scheduler that region left behind in the frame.
 *   DemoBanner        demo mode is `?demo=true` on a hosted app — a way of
 *                     showing a stranger the product without giving them an
 *                     account. A program somebody installed and pointed at
 *                     their own file has no such question to answer.
 *   MobileBreadcrumb  a back link that exists because a PHONE has no room for a
 *                     trail. A window has room, and a title bar of its own.
 *   RealtimeDot       "am I hearing about changes made somewhere else" — and
 *                     there is nowhere else. `capabilities().realtime` is false
 *                     for the local port, for exactly the same reason.
 *   (The offline-queue pair — OfflineQueueIndicator/OfflineQuickAdd — left
 *   the contract on 1 Sep 2026 when the unfed queue behind them was retired.
 *   Their lesson stands: they were found by the BUNDLE GREP and not by the
 *   walk, which is why both guards exist.)
 *
 * ── ANSWERED, FOR REAL ──────────────────────────────────────────────────────
 *
 *   IdentityMenu      the cloud's is a sign-out menu. This edition has no
 *                     sign-in to undo, so the honest answer to "who am I" is the
 *                     one `deviceIdentity.ts` gives: the ledger this window has
 *                     open.
 */

import { currentDeviceIdentity } from '../../services/local/deviceIdentity';
import type {
  ChromeHasBankFeeds,
  ChromeKeepsAttachments,
  ChromeHasHostedPages,
  ChromeHasLivePrices,
  ChromeLedgerIsAFile,
  ChromeOrnament
} from '../../editions/chrome';

// The same list the cloud half re-exports, for the same reason: a specifier is
// only a substitution if both sides answer for the same vocabulary.
export type {
  ChromeHasBankFeeds,
  ChromeOrnament
} from '../../editions/chrome';

/** The last segment of a path, for a window that has a file rather than a user. */
const fileName = (path: string): string => {
  const cut = Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\'));
  return cut === -1 ? path : path.slice(cut + 1);
};

/**
 * Whose ledger this window has open.
 *
 * Read at render rather than subscribed to, which is what `deviceIdentity.ts`
 * says the identity is for: it cannot change under a mounted tree, because
 * opening a different ledger replaces the document and re-boots the app against
 * it. `null` is the chooser — a window with no file open, which is the first
 * thing a desktop shows and is not an error.
 */
export const IdentityMenu: ChromeOrnament = () => {
  const identity = currentDeviceIdentity();
  if (identity === null) return null;
  return (
    <span
      className="text-sm text-white/80 max-w-[16rem] truncate"
      title={identity.path}
    >
      {fileName(identity.path)}
    </span>
  );
};

/** No feed to schedule. See the header's first group. */
export const BackgroundWork: ChromeOrnament = () => null;

/** No hosted demo to be in. */
export const DemoBanner: ChromeOrnament = () => null;

/** A window is not a phone. */
export const MobileBreadcrumb: ChromeOrnament = () => null;

/** Nowhere else for a change to be made. */
export const RealtimeDot: ChromeOrnament = () => null;

/**
 * Never here. Ask sends a question, and the figures Claude reads to answer
 * it, to Anthropic through our server; a program whose promise is that the
 * money never leaves the machine cannot offer that (owner, 14 Nov 2026).
 */
export const AskButton: ChromeOrnament = () => null;

/** No server, no tokens, no sync — see editions/chrome.ts. */
export const CHROME_HAS_BANK_FEEDS: ChromeHasBankFeeds = false;

/** No server to fetch them: see editions/chrome.ts. */
export const CHROME_HAS_LIVE_PRICES: ChromeHasLivePrices = false;

/**
 * "What's new" and "Send feedback" belong to the hosted site, and the second
 * posts what a person typed to a server. Neither is linked from here.
 */
export const CHROME_HAS_HOSTED_PAGES: ChromeHasHostedPages = false;

/** Kept in a folder beside the ledger; /documents lists them. */
export const CHROME_KEEPS_ATTACHMENTS: ChromeKeepsAttachments = 'folder';

/** The file this window has open. */
export const CHROME_LEDGER_IS_A_FILE: ChromeLedgerIsAFile = true;
