// Runs in Vercel's node runtime as well as the browser (api/_lib/forecast-push.ts):
// every relative import here must carry .js, and none may reach the browser's
// services (see src/test/serverlessImportClosure.test.ts).
import { detectRecurring, type RecurringDetection } from './recurringDetection.js';
import { recurringAnswerKey } from './recurringAnswerKey.js';

/**
 * WHICH DETECTED PATTERNS THE USER HAS CONFIRMED, given the stored answer
 * keys. The rule and its reasons are in utils/confirmedRecurring, which
 * re-exports both functions; they live here (3 Dec 2026) so the server can
 * ask the same question without loading the suggestion store's browser half.
 */

/**
 * Has the user confirmed this pattern, under any label it has worn, or, for a
 * linked transfer, under any label its other leg has worn? One standing order
 * is one verdict (owner, 2 Dec 2026): confirming the leg in the current
 * account confirms the leg in the savings account too.
 */
export function isConfirmedPattern(detection: RecurringDetection, confirmedKeys: ReadonlySet<string>): boolean {
  const own = detection.payeeKeys.some(payee =>
    confirmedKeys.has(recurringAnswerKey(detection.accountId, detection.direction, payee)));
  const other = detection.counterpart;
  return own || (other !== null && other.payeeKeys.some(payee =>
    confirmedKeys.has(recurringAnswerKey(other.accountId, other.direction, payee))));
}

type DetectableTransaction = Parameters<typeof detectRecurring>[0][number];

export function confirmedRecurringPatterns(
  transactions: readonly DetectableTransaction[],
  confirmedKeys: ReadonlySet<string>,
  now: Date
): RecurringDetection[] {
  const isVouched = (accountId: string, direction: 'in' | 'out', payeeKey: string): boolean =>
    confirmedKeys.has(recurringAnswerKey(accountId, direction, payeeKey));
  return detectRecurring(transactions, now, { isVouched }).filter(
    detection => !detection.stopped && isConfirmedPattern(detection, confirmedKeys)
  );
}
