import React from 'react';
import { useCurrencyDecimal } from '../../hooks/useCurrencyDecimal';
import { useLoanPayoff } from '../../hooks/useLoanPayoff';
import { formatDate } from '../../utils/dateFormatter';
import { formatCount } from '../../utils/localeFormat';
import { loanPayoffWords } from '../../utils/loanPayoffWords';
import type { Account } from '../../types';

/**
 * WHEN THIS LOAN WILL BE PAID OFF, beneath its register (owner's roadmap,
 * 1 Dec 2026: "Loans: interest rate, payoff projection").
 *
 * Drawn the way the Expected list above it is drawn, and for its reason: it is
 * a forecast, not part of the ledger. A dashed rule, quiet text, no colour.
 * Nothing here can be ticked or edited; the two things that change it are the
 * rate in Account Settings and what is expected into the account.
 *
 * Renders nothing unless the account is money owed, its owner has said a rate,
 * and something is owed: an estimate nobody asked for is not shown.
 */
export interface LoanPayoffNoteProps {
  account: Account | null | undefined;
  currency?: string;
}

export default function LoanPayoffNote({ account, currency }: LoanPayoffNoteProps): React.JSX.Element | null {
  const { formatCurrency } = useCurrencyDecimal();
  const estimate = useLoanPayoff(account);
  if (!estimate) return null;

  const words = loanPayoffWords(estimate.payoff, estimate.rate, {
    money: amount => formatCurrency(amount, currency),
    // In words and with its year: a payoff can be decades off, and a sentence reads a day better than 06/07/2029.
    day: isoDay => formatDate(`${isoDay}T00:00:00`, { day: 'numeric', month: 'long', year: 'numeric' }),
    count: formatCount,
  });
  if (!words) return null;

  return (
    <section
      aria-label="Payoff estimate"
      data-testid="loan-payoff"
      className="mt-3 pt-3 px-3 border-t-2 border-dashed border-gray-300 dark:border-gray-600 text-xs text-gray-500 dark:text-gray-400"
    >
      <p>
        <span className="font-semibold text-gray-600 dark:text-gray-300">Payoff estimate</span>
        {' · '}
        <span className="text-sm text-gray-700 dark:text-gray-200">{words.headline}</span>
      </p>
      {words.detail && <p className="mt-1">{words.detail}</p>}
      <p className="mt-1">{words.basis}</p>
    </section>
  );
}
