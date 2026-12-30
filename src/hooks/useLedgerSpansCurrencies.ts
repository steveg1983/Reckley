import { useMemo } from 'react';
import { useApp } from '../contexts/AppContextSupabase';
import { useCurrencyDecimal } from './useCurrencyDecimal';
import { useClosedAccounts } from './useClosedAccounts';

/**
 * Whether ANY account — open or closed — is held in something other than
 * the display currency. Closed included for the measured reason the name
 * and currency lookups include them: history lives there.
 */
export function useLedgerSpansCurrencies(): boolean {
  const { accounts } = useApp();
  const { displayCurrency } = useCurrencyDecimal();
  const closed = useClosedAccounts();

  return useMemo(
    () =>
      accounts.some(a => (a.currency || displayCurrency) !== displayCurrency) ||
      closed.some(a => (a.currency || displayCurrency) !== displayCurrency),
    [accounts, closed, displayCurrency]
  );
}

