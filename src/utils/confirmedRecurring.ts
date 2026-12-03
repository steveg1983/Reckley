import { dismissedKeys } from './suggestionDismissals';
import type { SuggestionDismissal } from '../types';

export { confirmedRecurringPatterns, isConfirmedPattern } from './confirmedPatterns';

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
