import { parseMoneyInput } from './decimal';
import { fixedSumFigures, termFromTotal, MAX_TERM_MONTHS, type FixedSumFigures } from './fixedSumLoan';
import { carriesInterestRate, interestRateForField, parseInterestRateInput } from './interestRate';
import type { Account, InterestMethod } from '../types';

/**
 * A LOAN'S INTEREST FIELDS, AS TYPED AND AS SAVED: the one implementation the
 * add-account form and Account Settings both use (owner, 3 Dec 2026).
 *
 * Five stored values: the rate, how the lender charges interest, and for a
 * loan whose interest was added in full at the start, what was borrowed, the
 * monthly payment and the number of payments. The person may give the total
 * to repay instead of the number of payments; the number is worked out from
 * it (utils/fixedSumLoan) and the total itself is never stored.
 *
 * ── SENT ONLY WHEN CHANGED ──────────────────────────────────────────────────
 * Each value is sent only when it differs from what is stored (on a create,
 * only when it was said): the columns arrive with migration 20261203150000,
 * and a database without them refuses the whole write when one is named. So
 * the migration is needed to SAVE these, never to save an account.
 *
 * ── WHAT IS ASKED ───────────────────────────────────────────────────────────
 * Only of a loan, a mortgage or a liability. The rate is asked unless the
 * interest was added at the start (then it is in what is owed, and the three
 * terms are asked instead). A field that is not on screen keeps what is
 * stored: switching the method back and forth never clears anything.
 */

export type InterestMethodChoice = '' | InterestMethod;

export interface LoanTermsDraft {
  interestMethod: InterestMethodChoice;
  interestRate: string;
  borrowed: string;
  monthlyPayment: string;
  termMonths: string;
  /** Typed instead of the number of payments; never stored. */
  totalToRepay: string;
}

export type StoredLoanTerms = Pick<
  Account,
  'interestRate' | 'interestMethod' | 'loanAmountBorrowed' | 'loanMonthlyPayment' | 'loanTermMonths'
>;

export interface LoanTermValues {
  interestRate: number | null;
  interestMethod: InterestMethod | null;
  loanAmountBorrowed: number | null;
  loanMonthlyPayment: number | null;
  loanTermMonths: number | null;
}

export type LoanTermsReading =
  | { ok: true; updates: Partial<LoanTermValues> }
  | { ok: false; reason: string };

export const EMPTY_LOAN_TERMS_DRAFT: LoanTermsDraft = {
  interestMethod: '',
  interestRate: '',
  borrowed: '',
  monthlyPayment: '',
  termMonths: '',
  totalToRepay: '',
};

const moneyForField = (value: number | null | undefined): string =>
  value === null || value === undefined || !Number.isFinite(value) ? '' : String(value);

/** The fields as an account's stored values show them; blank for "not said". */
export function loanTermsDraftFrom(stored: StoredLoanTerms | null | undefined): LoanTermsDraft {
  if (!stored) return EMPTY_LOAN_TERMS_DRAFT;
  return {
    interestMethod: stored.interestMethod ?? '',
    interestRate: interestRateForField(stored.interestRate),
    borrowed: moneyForField(stored.loanAmountBorrowed),
    monthlyPayment: moneyForField(stored.loanMonthlyPayment),
    termMonths: stored.loanTermMonths === null || stored.loanTermMonths === undefined ? '' : String(stored.loanTermMonths),
    totalToRepay: '',
  };
}

/** The rate field is on screen for these. */
export function asksInterestRate(type: unknown, method: InterestMethodChoice): boolean {
  return carriesInterestRate(type) && method !== 'added';
}

/** The three terms are on screen for these. */
export function asksLoanTerms(type: unknown, method: InterestMethodChoice): boolean {
  return carriesInterestRate(type) && method === 'added';
}

type Parsed<T> = { ok: true; value: T } | { ok: false; reason: string };

const positiveMoney = (raw: string, reason: string): Parsed<number | null> => {
  if (raw.trim() === '') return { ok: true, value: null };
  const value = parseMoneyInput(raw);
  return value !== null && value > 0 ? { ok: true, value } : { ok: false, reason };
};

const wholeMonths = (raw: string): Parsed<number | null> => {
  const typed = raw.trim();
  if (typed === '') return { ok: true, value: null };
  const months = /^\d+$/.test(typed) ? Number(typed) : NaN;
  return months >= 1 && months <= MAX_TERM_MONTHS
    ? { ok: true, value: months }
    : { ok: false, reason: `Enter the number of monthly payments as a whole number from 1 to ${MAX_TERM_MONTHS}.` };
};

/** The three terms the draft describes, read and checked; the total resolved into a number of payments. */
function readTerms(draft: LoanTermsDraft): Parsed<Pick<LoanTermValues, 'loanAmountBorrowed' | 'loanMonthlyPayment' | 'loanTermMonths'>> {
  const borrowed = positiveMoney(draft.borrowed, 'Enter the amount borrowed as an amount more than nothing, such as 12,000.');
  if (!borrowed.ok) return borrowed;
  const monthly = positiveMoney(draft.monthlyPayment, 'Enter the monthly payment as an amount more than nothing, such as 250.');
  if (!monthly.ok) return monthly;
  const months = wholeMonths(draft.termMonths);
  if (!months.ok) return months;
  const total = positiveMoney(draft.totalToRepay, 'Enter the total to repay as an amount more than nothing, or leave it blank.');
  if (!total.ok) return total;

  let termMonths = months.value;
  if (total.value !== null) {
    if (monthly.value === null) {
      return { ok: false, reason: 'To work out the number of payments from the total, enter the monthly payment too.' };
    }
    const fromTotal = termFromTotal(total.value, monthly.value);
    if (!fromTotal.ok) return fromTotal;
    if (termMonths !== null && termMonths !== fromTotal.termMonths) {
      return {
        ok: false,
        reason: 'The total to repay is not the monthly payment times the number of payments. Check them, or clear one.',
      };
    }
    termMonths = fromTotal.termMonths;
  }

  if (borrowed.value !== null && monthly.value !== null && termMonths !== null) {
    const figures = fixedSumFigures({ borrowed: borrowed.value, monthlyPayment: monthly.value, termMonths });
    if (!figures.ok) return figures;
  }
  return {
    ok: true,
    value: { loanAmountBorrowed: borrowed.value, loanMonthlyPayment: monthly.value, loanTermMonths: termMonths },
  };
}

/**
 * Every derived figure the draft's terms give, for the screen to show as the
 * person types; null until all three are known and agree.
 */
export function draftFigures(draft: LoanTermsDraft): FixedSumFigures | null {
  const terms = readTerms(draft);
  if (!terms.ok) return null;
  const { loanAmountBorrowed, loanMonthlyPayment, loanTermMonths } = terms.value;
  if (loanAmountBorrowed === null || loanMonthlyPayment === null || loanTermMonths === null) return null;
  const answer = fixedSumFigures({ borrowed: loanAmountBorrowed, monthlyPayment: loanMonthlyPayment, termMonths: loanTermMonths });
  return answer.ok ? answer.figures : null;
}

/**
 * What to send for an account of `type` whose stored values are `stored`
 * (null for a new account), or the reason, in words, nothing can be saved.
 */
export function loanTermUpdates(type: unknown, draft: LoanTermsDraft, stored: StoredLoanTerms | null): LoanTermsReading {
  if (!carriesInterestRate(type)) return { ok: true, updates: {} };
  const before: LoanTermValues = {
    interestRate: stored?.interestRate ?? null,
    interestMethod: stored?.interestMethod ?? null,
    loanAmountBorrowed: stored?.loanAmountBorrowed ?? null,
    loanMonthlyPayment: stored?.loanMonthlyPayment ?? null,
    loanTermMonths: stored?.loanTermMonths ?? null,
  };
  const after: LoanTermValues = { ...before, interestMethod: draft.interestMethod === '' ? null : draft.interestMethod };

  if (asksInterestRate(type, draft.interestMethod)) {
    const rate = parseInterestRateInput(draft.interestRate);
    if (!rate.ok) return rate;
    after.interestRate = rate.rate;
  }
  if (asksLoanTerms(type, draft.interestMethod)) {
    const terms = readTerms(draft);
    if (!terms.ok) return terms;
    Object.assign(after, terms.value);
  }

  const updates: Partial<LoanTermValues> = {};
  const keys = Object.keys(after) as (keyof LoanTermValues)[];
  for (const key of keys) {
    if (after[key] !== before[key]) Object.assign(updates, { [key]: after[key] });
  }
  return { ok: true, updates };
}
