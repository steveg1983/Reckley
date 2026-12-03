/**
 * Seeding the demo's ledger into the store the app reads.
 *
 * Split out of `utils/demoData.ts` in the mount slice's second half. That file
 * is the sample finances and is now edition-blind object literals; this is the
 * one function that wrote them somewhere, and where it writes them is a browser.
 * `demoData.ts`'s header carries the measurement that asked for the split.
 *
 * There is no device half of this and there will not be one. Demo mode is
 * `?demo=true` on a hosted app — a way of showing a stranger the product without
 * giving them an account — and a program somebody installed and pointed at their
 * own file has no such question to answer. `desktop/editions/chrome.tsx` says
 * the same thing about the yellow banner, and `editions/cloud/session.ts` is the
 * only caller.
 */

import { storageAdapter, STORAGE_KEYS } from '../services/storageAdapter';
import { createScopedLogger } from '../loggers/scopedLogger';
import { isMnyLocalImportRequested } from './mnyLocalImport';
import { isDemoMode } from './demoData';

const demoLogger = createScopedLogger('DemoData');

/** The visitor's own day, as YYYY-MM-DD: the day the demo's ledger ends on. */
const localToday = (): string => {
  const now = new Date();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${now.getFullYear()}-${month}-${day}`;
};

/**
 * Seed the demo, through the SAME storage the app reads from.
 *
 * WHAT IS SEEDED is the showcase ledger (`demo/showcaseSeed`): the ten years
 * the landing page's screenshots are taken of, ending on the visitor's own day
 * so the current month is a month in progress. Until 1 Dec 2026 this wrote
 * five dollar accounts at "Demo Bank" and a hundred random rows, which was
 * enough to exercise a screen and nothing like the product; the public demo
 * is a stranger's first look at it.
 *
 * WHERE IT GOES is memory. In a demo session `storageAdapter` keeps everything
 * in a map and never touches the browser's stores (its header says why: a
 * sample ledger left on disk is uploaded into the next account that signs in
 * there). So a reload starts the demo again, and the "seed only when there is
 * nothing to show" check below is what keeps a visitor's edits for as long as
 * the page lives: the boot effect re-runs, and must not throw them away.
 *
 * The builder is fetched when it is wanted. It is some thirty kilobytes that a
 * signed-in user never needs, and this module is on their boot path.
 *
 * The caller is `editions/cloud/session.ts`, and only for a SIGNED-OUT boot.
 * A signed-in session has an account of its own to read.
 */
export const initializeDemoData = async (): Promise<void> => {
  if (!isDemoMode()) return;
  // The DEV-only Money import seeds the same keys from a real file and reloads
  // the page itself. Sample data would only fight it.
  if (isMnyLocalImportRequested()) return;

  const existingAccounts = await storageAdapter.get<unknown[]>(STORAGE_KEYS.ACCOUNTS);
  if (Array.isArray(existingAccounts) && existingAccounts.length > 0) {
    return;
  }

  const { buildShowcaseBrowserLedger } = await import('../demo/showcaseSeed');
  const ledger = buildShowcaseBrowserLedger(localToday());

  await storageAdapter.setMany<unknown>([
    { key: STORAGE_KEYS.ACCOUNTS, value: ledger.accounts },
    { key: STORAGE_KEYS.TRANSACTIONS, value: ledger.transactions },
    { key: STORAGE_KEYS.CATEGORIES, value: ledger.categories },
    { key: STORAGE_KEYS.BUDGETS, value: ledger.budgets },
    { key: STORAGE_KEYS.GOALS, value: [] },
    // What the household expects, made by hand: never transactions.
    { key: STORAGE_KEYS.EXPECTED_ITEMS, value: ledger.expectedItems },
    // The regular payments the household has confirmed, so there is a forecast to see.
    { key: STORAGE_KEYS.SUGGESTION_DISMISSALS, value: ledger.confirmedPatterns },
  ]);
  // Holdings have no key in that store. The demo keeps them beside it, in
  // memory, where the data layer's holdings branch finds them.
  const { seedDemoInvestments } = await import('../demo/demoInvestments');
  seedDemoInvestments(ledger.investments);

  demoLogger.info('Demo seeded with the showcase ledger', {
    accounts: ledger.accounts.length,
    transactions: ledger.transactions.length,
  });
};
