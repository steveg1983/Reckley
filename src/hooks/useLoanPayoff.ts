import { useMemo } from 'react';
import { useApp } from '../contexts/AppContextSupabase';
import { useExpectedInputs } from './useExpectedItems';
import { estimateLoanPayoff, type LoanPayoffEstimate } from '../utils/loanPayoffEstimate';
import { todayIsoDay } from '../utils/futureDate';
import { compareText } from '../utils/localeFormat';
import type { Account } from '../types';

/**
 * The payoff estimate for one account (utils/loanPayoffEstimate), or null when
 * there is none to make.
 *
 * Nothing is fetched and nothing is stored: it reads the ledger, the stored
 * verdicts and the stored plans the app already holds, asked for once as every
 * forecast surface asks. The cost is one selection over the account's own
 * rows, memoised on its inputs.
 */
export function useLoanPayoff(account: Account | null | undefined): LoanPayoffEstimate | null {
  const { transactions } = useApp();
  const { confirmedKeys, plans } = useExpectedInputs();
  const today = todayIsoDay();

  return useMemo(() => {
    if (!account) return null;
    return estimateLoanPayoff({
      account,
      transactions,
      confirmedKeys,
      handMade: plans.items,
      says: plans.says,
      today,
      compareLabels: compareText,
    });
  }, [account, transactions, confirmedKeys, plans, today]);
}
