import { interestRateLabel } from './interestRate';
import type { LoanPayoff } from './loanPayoff';

/**
 * THE PAYOFF ESTIMATE, IN WORDS (owner's roadmap, 1 Dec 2026).
 *
 * Kept apart from the component so the sentences can be read and tested
 * without a screen. Every figure is an estimate and says so ("about"); a date
 * is the day of the payment that clears the loan.
 *
 * "Say the consequence, then the remedy": when no date can be named the
 * sentence says why, and what would let one be named.
 */

/** How far ahead the payoff is looked for, in years. */
export const LOAN_HORIZON_YEARS = 40;

export interface LoanPayoffFormat {
  money: (amount: number) => string;
  /** A day, YYYY-MM-DD, as the region writes one. */
  day: (isoDay: string) => string;
  count: (value: number) => string;
}

export interface LoanPayoffWords {
  /** The answer. */
  headline: string;
  /** What follows from it, or what to do; null when there is nothing to add. */
  detail: string | null;
  /** What the estimate was made from, and that it is one. */
  basis: string;
}

/** The sentences for one estimate, or null when nothing is owed. */
export function loanPayoffWords(payoff: LoanPayoff, annualRatePercent: number, format: LoanPayoffFormat): LoanPayoffWords | null {
  if (payoff.status === 'nothing-owed') return null;

  const rate = interestRateLabel(annualRatePercent);
  const basis = `An estimate at ${rate} a year, from what is owed today and the payments expected into this account. Your lender's own figures will differ a little.`;

  if (payoff.status === 'no-payments') {
    return {
      headline: 'No payoff date yet: nothing is expected into this account.',
      detail: 'Confirm its regular payment on Recurring Payments, or add a payment with a date after today, and the estimate appears here.',
      basis,
    };
  }

  if (payoff.status === 'paid-off') {
    const payments = payoff.paymentCount === 1 ? '1 more payment' : `${format.count(payoff.paymentCount)} more payments`;
    return {
      headline: `Paid off on ${format.day(payoff.payoffDate)}, after ${payments}.`,
      detail: payoff.interest > 0
        ? `Interest from today to then: about ${format.money(payoff.interest)}. The last payment: about ${format.money(payoff.finalPayment)}.`
        : `No interest at ${rate}. The last payment: ${format.money(payoff.finalPayment)}.`,
      basis,
    };
  }

  if (!payoff.reducing) {
    return {
      headline: `The payments expected do not cover the interest at ${rate}, so what is owed is not going down.`,
      detail: `In ${format.count(LOAN_HORIZON_YEARS)} years it would be about ${format.money(payoff.owedAtEnd)}.`,
      basis,
    };
  }

  return {
    headline: `Not paid off in the next ${format.count(LOAN_HORIZON_YEARS)} years with the payments expected.`,
    detail: `Still owed then: about ${format.money(payoff.owedAtEnd)}.`,
    basis,
  };
}
