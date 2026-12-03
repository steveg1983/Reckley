import { useMemo } from 'react';
import { useBankConnectionSnapshot } from '@service';
import { useApp } from '../contexts/AppContextSupabase';
import { useExpectedInputs } from './useExpectedItems';
import { pendingAtBankOf } from './usePendingAtBank';
import { forecastWarningDay } from '../utils/forecastWarning';
import { warningLineLevel } from '../utils/warningLine';
import { todayIsoDay } from '../utils/futureDate';
import { compareText } from '../utils/localeFormat';

/**
 * For each open account with a warning line, the first day in the next
 * thirty that its forecast goes past that line (utils/forecastWarning), keyed
 * by account id; an account with no crossing is absent.
 *
 * Reads only what the app already holds: the ledger, the stored verdicts and
 * plans (asked for once, as every forecast surface asks), and the bank's
 * pending totals off the connections in memory. No fetch of its own.
 *
 * Accounts without a line are skipped before any work, so the cost is one
 * forecast per armed account, each two passes over the ledger to scope it and
 * one pattern detection over that account's own rows; memoised on the inputs,
 * so a render that changes none of them does none of it.
 */
export function useForecastWarnings(): ReadonlyMap<string, string> {
  const { accounts, transactions } = useApp();
  const { confirmedKeys, plans } = useExpectedInputs();
  const connections = useBankConnectionSnapshot();
  const today = todayIsoDay();

  return useMemo(() => {
    const crossings = new Map<string, string>();
    for (const account of accounts) {
      if (warningLineLevel(account) === null) continue;
      const pending = pendingAtBankOf(connections, account.id);
      const day = forecastWarningDay({
        account,
        transactions,
        confirmedKeys,
        handMade: plans.items,
        says: plans.says,
        pendingTotal: pending ? pending.total : null,
        today,
        compareLabels: compareText,
      });
      if (day !== null) crossings.set(account.id, day);
    }
    return crossings;
  }, [accounts, transactions, confirmedKeys, plans, connections, today]);
}
