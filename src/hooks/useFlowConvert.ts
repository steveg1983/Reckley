import { useMemo } from 'react';
import type { Account } from '../types';
import { toDecimal } from '../utils/decimal';
import type { FlowFactorResolver } from '../utils/incomeExpense';
import type { NetWorthConversion } from '../utils/netWorthSeries';
import { useCurrencyDecimal } from './useCurrencyDecimal';
import { useNetWorthConversion } from './useNetWorthConversion';

/** Each row's factor at its own day's rate; null where there is none. */
export const datedFactors =
  (conversionAt: (date: Date) => NetWorthConversion | null): FlowFactorResolver =>
  row => {
    const conversion = conversionAt(new Date(row.date));
    // Today's rate stands in for a balance, never for a payment.
    if (conversion === null || conversion.atTodaysRate?.has(row.accountId)) return null;
    return conversion.factors.get(row.accountId) ?? null;
  };

/**
 * THE FLOWS SEAM'S RESOLVER (the disclosure ruling, 22 Aug §7 phase 1):
 * each row's factor into the display currency at the row's OWN date, from
 * the same ECB history the net-worth series values itself against — so a
 * 2017 dollar purchase converts at 2017's rate, never today's.
 *
 * ONE hook for every surface that aggregates flows — the report dataset,
 * the dashboard's income-and-expenses card, the report widgets — which is
 * ruling C by construction: surfaces that share the resolver cannot sum the
 * same money on different bases.
 *
 * Undefined while the history is unavailable: the aggregators then stay
 * NATIVE and the surface's mixed-currency disclosure keeps saying so. The
 * seam converts on the real basis or not at all, never on a third one
 * nobody stated. The whole history is fetched (one small cached request),
 * so a row outside any particular window still resolves at its own date.
 */
export function useFlowConvert(accounts: readonly Account[]): FlowFactorResolver | undefined {
  const { conversionAt, historical } = useNetWorthConversion(accounts, {
    range: { from: null, to: null },
  });
  return useMemo<FlowFactorResolver | undefined>(() => {
    if (!historical || conversionAt === null) return undefined;
    return datedFactors(conversionAt);
  }, [historical, conversionAt]);
}

const NOTHING = toDecimal(0);

/**
 * The same factors for a surface that prints one TOTAL. A payment in another
 * currency with no rate counts as nothing there, and `MixedCurrencyDisclosure`
 * names the currencies that were left out: a dollar is never added as a pound.
 *
 * A list that counts what it left out asks `useFlowConvert`, whose null says so
 * row by row.
 */
export function countOnlyWhatConverts(
  convert: FlowFactorResolver | undefined,
  accounts: readonly Pick<Account, 'id' | 'currency'>[],
  displayCurrency: string
): FlowFactorResolver | undefined {
  const foreign = new Set(
    accounts.filter(account => (account.currency || displayCurrency) !== displayCurrency).map(account => account.id)
  );
  if (foreign.size === 0) return convert;
  return row => convert?.(row) ?? (foreign.has(row.accountId) ? NOTHING : null);
}

/** Give this CLOSED accounts too: their rows are in the ledger like any other. */
export function useTotalsConvert(accounts: readonly Account[]): FlowFactorResolver | undefined {
  const convert = useFlowConvert(accounts);
  const { displayCurrency } = useCurrencyDecimal();
  return useMemo(() => countOnlyWhatConverts(convert, accounts, displayCurrency), [convert, accounts, displayCurrency]);
}
