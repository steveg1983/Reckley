import React from 'react';
import { useCurrencyDecimal } from '../../hooks/useCurrencyDecimal';
import { useLoanPayoff } from '../../hooks/useLoanPayoff';
import { formatDate } from '../../utils/dateFormatter';
import { formatCount } from '../../utils/localeFormat';
import {
  addedInterestPayoffWords,
  fixedSumWords,
  loanPayoffWords,
  SETTLE_EARLY_WORDS,
  type LoanPayoffFormat,
} from '../../utils/loanPayoffWords';
import type { Account } from '../../types';

/**
 * WHEN THIS LOAN WILL BE PAID OFF, beneath its register (owner's roadmap,
 * 1 Dec 2026: "Loans: interest rate, payoff projection").
 *
 * Drawn the way the Expected list above it is drawn, and for its reason: it is
 * a forecast, not part of the ledger. A dashed rule, quiet text, no colour.
 * Nothing here can be ticked or edited; what changes it is the account's
 * interest settings in Account Settings and what is expected into it.
 *
 * Two ways a lender charges interest (owner, 3 Dec 2026). Added as it goes:
 * the rate is modelled on what is owed. Added in full at the start (car
 * finance): none is modelled on top, the three figures give the interest over
 * the whole loan and its rates, and one line says what settling early does,
 * without naming a figure: by law a settlement carries a rebate of interest.
 *
 * Renders nothing unless the account is money owed, its owner has said how
 * interest is charged or a rate, and something is owed.
 */
export interface LoanPayoffNoteProps {
  account: Account | null | undefined;
  currency?: string;
}

export default function LoanPayoffNote({ account, currency }: LoanPayoffNoteProps): React.JSX.Element | null {
  const { formatCurrency } = useCurrencyDecimal();
  const estimate = useLoanPayoff(account);
  if (!estimate) return null;

  const format: LoanPayoffFormat = {
    money: amount => formatCurrency(amount, currency),
    // In words and with its year: a payoff can be decades off, and a sentence reads a day better than 06/07/2029.
    day: isoDay => formatDate(`${isoDay}T00:00:00`, { day: 'numeric', month: 'long', year: 'numeric' }),
    count: formatCount,
  };
  const words = estimate.method === 'reducing'
    ? loanPayoffWords(estimate.payoff, estimate.rate, format)
    : addedInterestPayoffWords(estimate.payoff, estimate.statedMonthlyPayment, format);
  if (!words) return null;
  const figures = estimate.method === 'added' && estimate.figures ? fixedSumWords(estimate.figures, format) : [];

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
      {figures.map(sentence => <p key={sentence} className="mt-1">{sentence}</p>)}
      <p className="mt-1">{words.basis}</p>
      {estimate.method === 'added' && <p className="mt-1">{SETTLE_EARLY_WORDS}</p>}
    </section>
  );
}
