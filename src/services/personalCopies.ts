/**
 * What the browser keeps of a person's money beside their transactions, and the
 * one place that takes it away when nobody is signed in.
 *
 * `services/transactionCache` holds the transactions and is cleared on its own.
 * These are the plain `localStorage` copies of account names, balances and what
 * the bell said. Settings are not here: they stay with the browser on purpose
 * (`preferencesService.detach`).
 *
 * Two things are left, because neither names anything nor carries an amount:
 * the ids of recent payments (`recentPaymentsMet`), without which a payment that
 * came in while signed out would never be mentioned, and the times budget
 * warnings were raised, without which signing back in would repeat them.
 */

const KEYS: ReadonlySet<string> = new Set([
  // The bell, before it was kept per person.
  'recentActivities',
  'lastActivityCheck',
  'money_management_notifications',
  // Weekly and monthly summaries, saved by a page since retired. They list every
  // account's balance, and a browser that used it still holds them.
  'financialSummaries',
  'lastSummaryGenerated',
  // Written by providers since retired, and never read back.
  'money_management_accounts',
  'money_management_categories',
  'money_management_transactions',
  'money_management_budgets',
  'money_management_goals'
]);

const PREFIXES = ['recentActivities:', 'account_balance_'] as const;

const isPersonalCopy = (key: string): boolean =>
  KEYS.has(key) || PREFIXES.some((prefix) => key.startsWith(prefix));

/** Never throws: a browser that refuses storage has nothing kept in it. */
export function forgetPersonalCopies(): void {
  try {
    const storage = window.localStorage;
    const held = Array.from({ length: storage.length }, (_, index) => storage.key(index));
    for (const key of held) {
      if (key !== null && isPersonalCopy(key)) storage.removeItem(key);
    }
  } catch {
    // Nothing to forget.
  }
}
