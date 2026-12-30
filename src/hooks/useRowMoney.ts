import { useCallback, useMemo } from 'react';
import { useApp } from '../contexts/AppContextSupabase';
import { foreignCurrencyAccountIds } from '../utils/budgetSpending';
import { toDecimal } from '../utils/decimal';
import type { RowWorth } from '../utils/rowWorth';
import { useAccountCurrencies } from './useAccountNames';
import { useCurrencyDecimal } from './useCurrencyDecimal';
import { useFlowConvert } from './useFlowConvert';
import { useHistoricalAccounts } from './useHistoricalAccounts';

/**
 * A payment's amount in its OWN account's currency, closed accounts included:
 * what any list of payments prints. In the display currency, a $40 payment read
 * as £40, on the very screens that ask whether two payments are the same money.
 */
export function useRowMoney(): (amount: number, accountId: string) => string {
  const { formatCurrency } = useCurrencyDecimal();
  const currencyOf = useAccountCurrencies();
  return useCallback(
    (amount: number, accountId: string) => formatCurrency(amount, currencyOf(accountId)),
    [formatCurrency, currencyOf]
  );
}

/** What a TOTAL adds up. A null is left out and said to be, never added as it stands. */
export function useRowWorth(): RowWorth {
  const { accounts } = useApp();
  const { displayCurrency } = useCurrencyDecimal();
  const everyAccount = useHistoricalAccounts(accounts);
  const convert = useFlowConvert(everyAccount);
  const foreign = useMemo(() => foreignCurrencyAccountIds(everyAccount, displayCurrency), [everyAccount, displayCurrency]);
  return useCallback<RowWorth>(row => {
    if (!foreign.has(row.accountId)) return toDecimal(row.amount);
    const factor = convert?.(row) ?? null;
    return factor === null ? null : toDecimal(row.amount).times(factor);
  }, [foreign, convert]);
}
