import { toDecimal, type DecimalInstance } from './decimal';

/**
 * A LOAN WHOSE INTEREST WAS ADDED IN FULL AT THE START (owner, 3 Dec 2026).
 *
 * Most UK car finance works this way: the lender adds the interest for the
 * whole term to what was borrowed, and the person repays the sum in equal
 * monthly payments. The statement balance is "the 'total total', not just
 * principal". People know what they borrowed, the monthly payment and how
 * many payments there are, and often not the total; or they know the total
 * and the monthly payment. From either, the rest follows:
 *
 *   total to repay  = monthly payment x number of payments
 *   interest        = total to repay - amount borrowed (zero is 0% finance)
 *   flat rate a year = interest / borrowed / (months / 12)
 *   APR             = (1 + i)^12 - 1, where i is the monthly rate solving
 *                     borrowed = monthly x (1 - (1 + i)^-n) / i
 *
 * The APR is the effective annual rate of the payments against what was
 * borrowed, solved numerically by halving an interval: deterministic, the
 * same answer on every device. A lender's quoted APR takes in fees and its
 * own day counts, so the app calls every figure here "about".
 *
 * Nothing here is stored but the three figures the person typed: the total,
 * the interest and both rates are derived on every reading. None of it is
 * money that moves: no balance, budget or report reads it.
 *
 * Decimal throughout, as utils/loanPayoff is.
 */

export interface FixedSumTerms {
  /** What was borrowed, a positive figure. */
  borrowed: number;
  /** The equal monthly payment, a positive figure. */
  monthlyPayment: number;
  /** How many monthly payments, 1 to 600. */
  termMonths: number;
}

export interface FixedSumFigures extends FixedSumTerms {
  totalToRepay: number;
  /** The interest over the whole loan; zero for 0% finance. */
  interest: number;
  /** Interest a year as a percentage of what was borrowed. */
  flatRatePercent: number;
  /** The effective annual rate, a percentage. */
  aprPercent: number;
}

export type FixedSumAnswer =
  | { ok: true; figures: FixedSumFigures }
  | { ok: false; reason: string };

/** The longest term the app takes: fifty years of monthly payments. */
export const MAX_TERM_MONTHS = 600;

export const PAYMENTS_BELOW_BORROWED =
  'The payments come to less than was borrowed, so these figures cannot all be right. Check the amount borrowed, the monthly payment and the number of payments.';

/** How many halvings the solver takes: far past the twentieth significant digit. */
const SOLVER_STEPS = 200;

/** The present value of `months` payments of `monthly` at the monthly rate `i`. */
const presentValue = (monthly: DecimalInstance, months: number, i: DecimalInstance): DecimalInstance =>
  monthly.times(toDecimal(1).minus(i.plus(1).pow(-months))).dividedBy(i);

/**
 * The monthly rate at which `months` payments of `monthly` repay `borrowed`.
 * Zero when the payments come to exactly what was borrowed; null when they
 * come to less (there is no such rate at or above zero).
 */
export function monthlyRateFor(borrowed: number, monthly: number, months: number): DecimalInstance | null {
  const principal = toDecimal(borrowed);
  const payment = toDecimal(monthly);
  const total = payment.times(months);
  if (total.lessThan(principal)) return null;
  if (total.equals(principal)) return toDecimal(0);

  // The present value falls as the rate rises. Find a rate high enough that
  // it is below what was borrowed, then halve the interval between.
  let low = toDecimal(0);
  let high = toDecimal('0.01');
  while (presentValue(payment, months, high).greaterThan(principal)) {
    low = high;
    high = high.times(2);
  }
  for (let step = 0; step < SOLVER_STEPS; step += 1) {
    const middle = low.plus(high).dividedBy(2);
    if (middle.equals(low) || middle.equals(high)) break;
    if (presentValue(payment, months, middle).greaterThan(principal)) {
      low = middle;
    } else {
      high = middle;
    }
  }
  return low.plus(high).dividedBy(2);
}

/** Every derived figure from the three the person gave. */
export function fixedSumFigures(terms: FixedSumTerms): FixedSumAnswer {
  const { borrowed, monthlyPayment, termMonths } = terms;
  if (!(borrowed > 0) || !(monthlyPayment > 0)) {
    return { ok: false, reason: 'The amount borrowed and the monthly payment are each more than nothing.' };
  }
  if (!Number.isInteger(termMonths) || termMonths < 1 || termMonths > MAX_TERM_MONTHS) {
    return { ok: false, reason: `The number of monthly payments is a whole number from 1 to ${MAX_TERM_MONTHS}.` };
  }
  const principal = toDecimal(borrowed);
  const total = toDecimal(monthlyPayment).times(termMonths);
  const interest = total.minus(principal);
  const monthlyRate = monthlyRateFor(borrowed, monthlyPayment, termMonths);
  if (interest.isNegative() || monthlyRate === null) return { ok: false, reason: PAYMENTS_BELOW_BORROWED };

  const flat = interest.dividedBy(principal).dividedBy(toDecimal(termMonths).dividedBy(12)).times(100);
  const apr = monthlyRate.plus(1).pow(12).minus(1).times(100);
  return {
    ok: true,
    figures: {
      ...terms,
      totalToRepay: total.toDecimalPlaces(2).toNumber(),
      interest: interest.toDecimalPlaces(2).toNumber(),
      flatRatePercent: flat.toDecimalPlaces(4).toNumber(),
      aprPercent: apr.toDecimalPlaces(4).toNumber(),
    },
  };
}

export type TermFromTotal =
  | { ok: true; termMonths: number }
  | { ok: false; reason: string };

/**
 * The number of payments, from the total to repay and the monthly payment.
 * It must come out whole: the last payment may differ from the others by a
 * penny and no more, which is how a lender rounds a total into equal parts.
 */
export function termFromTotal(totalToRepay: number, monthlyPayment: number): TermFromTotal {
  if (!(totalToRepay > 0) || !(monthlyPayment > 0)) {
    return { ok: false, reason: 'The total to repay and the monthly payment are each more than nothing.' };
  }
  const total = toDecimal(totalToRepay);
  const payment = toDecimal(monthlyPayment);
  const months = total.dividedBy(payment).toDecimalPlaces(0);
  const lastPaymentOut = total.minus(payment.times(months)).abs();
  if (months.lessThan(1) || lastPaymentOut.greaterThan('0.01')) {
    return {
      ok: false,
      reason: 'The total to repay is not a whole number of monthly payments. Check both figures, or enter the number of payments instead.',
    };
  }
  if (months.greaterThan(MAX_TERM_MONTHS)) {
    return { ok: false, reason: `That is more than ${MAX_TERM_MONTHS} monthly payments. Check both figures.` };
  }
  return { ok: true, termMonths: months.toNumber() };
}

/** A rate for a sentence, to one decimal place: 7.6869 is "7.7%", 4 is "4%". */
export function percentForWords(percent: number): string {
  return `${toDecimal(percent).toDecimalPlaces(1).toString()}%`;
}
