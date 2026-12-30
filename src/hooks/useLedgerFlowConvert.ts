import { useApp } from '../contexts/AppContextSupabase';
import type { FlowFactorResolver } from '../utils/incomeExpense';
import { useFlowConvert } from './useFlowConvert';
import { useHistoricalAccounts } from './useHistoricalAccounts';

/**
 * useFlowConvert over EVERY account of the ledger, closed ones included.
 *
 * The context holds open accounts only, and its transactions hold everybody's:
 * a resolver built from the context's list has no factor for a closed dollar
 * account, and its rows were added in as if they were pounds. A surface that
 * adds up transactions asks for this one.
 */
export function useLedgerFlowConvert(): FlowFactorResolver | undefined {
  const { accounts } = useApp();
  return useFlowConvert(useHistoricalAccounts(accounts));
}
