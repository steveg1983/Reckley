import React from 'react';
import { useApp } from '../contexts/AppContextSupabase';
import { useHistoricalAccounts } from '../hooks/useHistoricalAccounts';
import { useNetWorthConversion } from '../hooks/useNetWorthConversion';
import { leftOutOfTotals } from '../utils/ratesWords';

/**
 * Names the currencies this page's totals leave out, for want of a rate.
 *
 * It used to say that totals counted other currencies unit for unit, which was
 * honest about a wrong number: a dollar went in as a pound. Since 30 December
 * 2026 such a payment is left out instead (`useTotalsConvert`), and this says
 * which ones and what to do.
 *
 * Renders NOTHING when every currency has a rate, and so nothing at all for a
 * single-currency ledger. The check spans CLOSED accounts, because the totals
 * it qualifies span their history. One line per page, under the page's primary
 * total.
 */
export default function MixedCurrencyDisclosure({
  className = '',
}: {
  className?: string;
}): React.JSX.Element | null {
  const { accounts } = useApp();
  const { undated, provenance } = useNetWorthConversion(useHistoricalAccounts(accounts), {
    range: { from: null, to: null },
  });

  if (undated.length === 0) return null;

  return (
    <p
      className={`text-dense text-gray-500 dark:text-gray-400 ${className}`.trim()}
      data-testid="mixed-currency-disclosure"
    >
      {leftOutOfTotals(undated, provenance?.linkOff === true)}
    </p>
  );
}
