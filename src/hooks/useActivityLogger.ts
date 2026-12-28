import { useEffect, useMemo, useRef } from 'react';
import { useIdentityKey } from '@identity';
import { useApp } from '../contexts/AppContextSupabase';
import { useNotifications } from '../contexts/NotificationContext';
import { logActivity, openActivityFeed } from './useActivityTracking';
import { useCurrencyDecimal } from './useCurrencyDecimal';
import { useRatesTo } from './useRatesTo';
import { formatCurrency } from '../utils/currency-decimal';
import { toDecimal } from '../utils/decimal';
import { isActivityQuiet } from '../utils/quietActivity';
import { arrivalNotices, recentPayments } from '../utils/arrivalNotices';
import { todayIsoDay } from '../utils/futureDate';

/** The ids, and only the ids, of the recent payments this browser has met. */
const metKey = (owner: string): string => `recentPaymentsMet:${owner}`;

function readMet(owner: string | null): ReadonlySet<string> | null {
  if (owner === null) return null;
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(metKey(owner)) ?? 'null');
    return Array.isArray(parsed) ? new Set(parsed.filter((id): id is string => typeof id === 'string')) : null;
  } catch {
    // Unreadable is the same as never written: start again, and say nothing.
    return null;
  }
}

function writeMet(owner: string | null, ids: readonly string[]): void {
  if (owner === null) return;
  try {
    localStorage.setItem(metKey(owner), JSON.stringify(ids));
  } catch {
    // Storage full or refused. The cost is a large payment said twice.
  }
}

/**
 * Puts what changes in the ledger on the bell.
 *
 * WHERE A NOTIFICATION GOES is decided here, when it is raised, and travels as
 * the `actionUrl` the bell already stores and navigates to: a register deep
 * link names the account and the transaction inside itself
 * (`/accounts/<id>?txn=<id>`, see utils/transactionDeepLink). A notification
 * stored by an older build carries `/accounts` or `/transactions` and still
 * lands somewhere sensible.
 *
 * Budget alerts are NOT raised here. They belong to NotificationContext, which
 * measures spending the way the Budget page draws its cards.
 */
export function useActivityLogger(): void {
  const { transactions, accounts } = useApp();
  const { largeTransactionAlertsEnabled, largeTransactionThreshold } = useNotifications();
  const { displayCurrency } = useCurrencyDecimal();
  const owner = useIdentityKey();
  const { loading: ratesLoading, rateOf } = useRatesTo(
    accounts.map((account) => account.currency), displayCurrency
  );
  const accountsById = useMemo(() => new Map(accounts.map((account) => [account.id, account])), [accounts]);

  useEffect(() => openActivityFeed(owner), [owner]);

  // "New" means a row that APPEARED during this session, tracked by id and
  // never by its date: a date says when the money moved, not when the row was
  // made. The first population is the baseline.
  //
  // One thing in the baseline can still be news: a large payment the bank sent
  // while the app was shut. The ids of recent payments are remembered between
  // visits for that alone, and a browser with none remembered says nothing.
  const seen = useRef<{ owner: string | null; ids: Set<string> } | null>(null);
  useEffect(() => {
    if (transactions.length === 0 || ratesLoading) return;
    const rule = {
      enabled: largeTransactionAlertsEnabled,
      threshold: largeTransactionThreshold,
      currency: displayCurrency,
      rateOf
    };

    if (seen.current === null || seen.current.owner !== owner) {
      seen.current = { owner, ids: new Set(transactions.map((row) => row.id)) };
      const recent = recentPayments(transactions, todayIsoDay());
      const met = readMet(owner);
      if (met !== null) {
        const unmet = recent.filter((row) => !met.has(row.id));
        for (const notice of arrivalNotices(unmet, transactions, accountsById, rule, true)) logActivity(notice);
      }
      writeMet(owner, recent.map((row) => row.id));
      return;
    }

    const { ids } = seen.current;
    const arrived = transactions.filter((row) => !ids.has(row.id));
    if (arrived.length === 0) return;
    for (const row of arrived) ids.add(row.id);
    writeMet(owner, recentPayments(transactions, todayIsoDay()).map((row) => row.id));
    if (isActivityQuiet()) return;
    for (const notice of arrivalNotices(arrived, transactions, accountsById, rule)) logActivity(notice);
  }, [
    transactions, accountsById, owner, ratesLoading, rateOf, displayCurrency,
    largeTransactionAlertsEnabled, largeTransactionThreshold
  ]);

  // Track account balance changes. A balance is written to the browser only for
  // somebody: signing out takes these away (services/personalCopies), and the
  // signed-out app must not put them back. With nobody, it is remembered for the
  // life of the page, which is all the demo needs.
  const balances = useRef(new Map<string, string>());
  useEffect(() => {
    accounts.forEach(account => {
      const key = `account_balance_${account.id}`;
      const prevBalance = owner === null ? balances.current.get(key) : localStorage.getItem(key);
      const currentBalance = account.balance.toString();

      if (prevBalance && prevBalance !== currentBalance && !isActivityQuiet()) {
        const diff = toDecimal(currentBalance).minus(toDecimal(prevBalance));
        if (diff.abs().greaterThanOrEqualTo('0.01')) {
          logActivity({
            type: 'account',
            title: `${account.name} Balance Updated`,
            description: `Balance changed by ${formatCurrency(diff.abs(), account.currency)}`,
            amount: diff.toNumber(),
            currency: account.currency,
            // THIS account's register, not the list of all of them: the next
            // question is always "which transaction did that?".
            actionUrl: `/accounts/${account.id}`
          });
        }
      }

      if (owner === null) balances.current.set(key, currentBalance);
      else localStorage.setItem(key, currentBalance);
    });
  }, [accounts, owner]);
}
