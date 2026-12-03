import { percentForWords, type FixedSumFigures } from './fixedSumLoan';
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

/*
 * ── INTEREST ADDED IN FULL AT THE START (owner, 3 Dec 2026) ────────────────
 * Most UK car finance: the interest for the whole term is already in what is
 * owed, so the estimate adds none on top, and says why.
 */

/** Settling early: the law gives a rebate of interest, so the figure is lower than the balance. */
export const SETTLE_EARLY_WORDS = 'Settling early usually costs less than this balance: ask the lender for a settlement figure.';

/**
 * The sentences for a loan whose interest was added at the start.
 * `statedMonthlyPayment` is the monthly payment the estimate was made from
 * when nothing is expected into the account; null when it was made from what
 * is expected.
 */
export function addedInterestPayoffWords(
  payoff: LoanPayoff,
  statedMonthlyPayment: number | null,
  format: LoanPayoffFormat
): LoanPayoffWords | null {
  if (payoff.status === 'nothing-owed') return null;

  const basis = statedMonthlyPayment === null
    ? 'An estimate from what is owed today and the payments expected into this account. The interest was added at the start, so it is already in what is owed and none is added on top.'
    : `Nothing is expected into this account, so this uses the monthly payment you entered, ${format.money(statedMonthlyPayment)}, from a month today. The interest was added at the start, so it is already in what is owed and none is added on top.`;

  if (payoff.status === 'no-payments') {
    return {
      headline: 'No payoff date yet: nothing is expected into this account.',
      detail: 'Confirm its regular payment on Recurring Payments, add a payment with a date after today, or enter the monthly payment in Account Settings, and the estimate appears here.',
      basis,
    };
  }

  if (payoff.status === 'paid-off') {
    const payments = payoff.paymentCount === 1 ? '1 more payment' : `${format.count(payoff.paymentCount)} more payments`;
    return {
      headline: `Paid off on ${format.day(payoff.payoffDate)}, after ${payments}.`,
      detail: `The last payment: about ${format.money(payoff.finalPayment)}.`,
      basis,
    };
  }

  return {
    headline: `Not paid off in the next ${format.count(LOAN_HORIZON_YEARS)} years with the payments expected.`,
    detail: `Still owed then: about ${format.money(payoff.owedAtEnd)}.`,
    basis,
  };
}

/** What the three figures a person gave come to, each "about". */
export function fixedSumWords(figures: FixedSumFigures, format: Pick<LoanPayoffFormat, 'money' | 'count'>): string[] {
  const payments = `${format.count(figures.termMonths)} ${figures.termMonths === 1 ? 'payment' : 'payments'} of ${format.money(figures.monthlyPayment)}`;
  if (!(figures.interest > 0)) {
    return [`${payments} repay ${format.money(figures.borrowed)}, what was borrowed: no interest is charged on this loan.`];
  }
  return [
    `${payments} come to about ${format.money(figures.totalToRepay)}, of which about ${format.money(figures.interest)} is interest over the whole loan.`,
    `That is a flat rate of about ${percentForWords(figures.flatRatePercent)} a year, or about ${percentForWords(figures.aprPercent)} APR.`,
  ];
}

/** The Forecast tab's second line, named and explained (utils/forecastInterestLine). */
export const INTEREST_LINE_NAME = 'With estimated interest (about)';

export function interestLineCaption(annualRatePercent: number): string {
  return `The dotted line adds interest at the ${interestRateLabel(annualRatePercent)} a year you entered, charged monthly. It is an estimate and is not in any balance.`;
}
