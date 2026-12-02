import { detectRecurring, type RecurringDetection } from './recurringDetection';
import { dismissedKeys, recurringAnswerKey } from './suggestionDismissals';
import type { SuggestionDismissal } from '../types';

/**
 * The recurring patterns the user has CONFIRMED and that are still running:
 * the one definition every forward-looking surface reads from.
 *
 * Lifted out of the Calendar's "Due next" panel (owner, 2 Dec 2026) so that
 * the register's Expected list and the Forecast tab cannot hold a different
 * idea of "confirmed" from the calendar. The rule is the Design handover's
 * (17 Aug, §5): an unconfirmed detection is the app's opinion, and an opinion
 * must never appear as a payment that is going to happen.
 *
 * The verdicts are handed to detection as well as applied after it: a
 * vouched payee is read leniently (its amounts need not repeat), which is the
 * whole point of marking a variable commitment recurring. A verdict is matched
 * across every label the pattern has worn, so a Confirm given before the bank
 * renamed the payee still counts.
 */

/** The stored answer keys of every pattern the user has confirmed. */
export function confirmedRecurringKeys(dismissals: readonly SuggestionDismissal[]): ReadonlySet<string> {
  return dismissedKeys([...dismissals], 'recurring-confirmed');
}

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
