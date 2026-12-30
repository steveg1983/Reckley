import { useApp } from '../contexts/AppContextSupabase';
import type { FlowFactorResolver } from '../utils/incomeExpense';
import { useTotalsConvert } from './useFlowConvert';
import { useHistoricalAccounts } from './useHistoricalAccounts';

/**
 * useTotalsConvert over EVERY account of the ledger, closed ones included.
 *
 * The context holds open accounts only, and its transactions hold everybody's:
 * a resolver built from the context's list has no factor for a closed dollar
 * account, so its rows would be left out of every total. A surface that
 * adds up transactions asks for this one.
 */
export function useLedgerFlowConvert(): FlowFactorResolver | undefined {
  const { accounts } = useApp();
  return useTotalsConvert(useHistoricalAccounts(accounts));
}
