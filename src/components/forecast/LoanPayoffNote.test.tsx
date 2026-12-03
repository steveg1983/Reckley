import { render, screen } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import LoanPayoffNote from './LoanPayoffNote';
import type { LoanPayoffEstimate } from '../../utils/loanPayoffEstimate';
import type { Account } from '../../types';

/**
 * The payoff estimate beneath a loan's register. The estimate itself is
 * utils/loanPayoffEstimate's and is tested there; this is what is drawn from
 * one. Every figure invented.
 */

let estimate: LoanPayoffEstimate | null = null;
vi.mock('../../hooks/useLoanPayoff', () => ({ useLoanPayoff: () => estimate }));
vi.mock('../../hooks/useCurrencyDecimal', () => ({
  useCurrencyDecimal: () => ({ formatCurrency: (amount: number) => `£${amount.toFixed(2)}` }),
}));

const loan: Account = {
  id: 'acc-loan', name: 'Synthetic Loan', type: 'loan', balance: -1200, currency: 'GBP',
  institution: '', lastUpdated: new Date('2026-12-01'), interestRate: 6.9,
};

describe('LoanPayoffNote', () => {
  beforeEach(() => {
    estimate = null;
  });

  it('draws nothing when there is no estimate to make', () => {
    const { container } = render(<LoanPayoffNote account={loan} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('says the day, the payments and the interest, and that it is an estimate', () => {
    estimate = {
      rate: 6.9,
      payoff: { status: 'paid-off', payoffDate: '2031-06-03', paymentCount: 54, finalPayment: 120.5, interest: 812.4 },
    };
    render(<LoanPayoffNote account={loan} currency="GBP" />);

    const note = screen.getByRole('region', { name: 'Payoff estimate' });
    expect(note).toHaveTextContent(/Paid off on .*2031.*, after 54 more payments\./);
    expect(note).toHaveTextContent('Interest from today to then: about £812.40.');
    expect(note).toHaveTextContent('An estimate at 6.9% a year');
  });

  it('says why there is no date when nothing is expected in', () => {
    estimate = { rate: 6.9, payoff: { status: 'no-payments' } };
    render(<LoanPayoffNote account={loan} />);
    expect(screen.getByRole('region', { name: 'Payoff estimate' }))
      .toHaveTextContent('No payoff date yet: nothing is expected into this account.');
  });

  it('draws nothing when nothing is owed', () => {
    estimate = { rate: 6.9, payoff: { status: 'nothing-owed' } };
    const { container } = render(<LoanPayoffNote account={loan} />);
    expect(container).toBeEmptyDOMElement();
  });
});
