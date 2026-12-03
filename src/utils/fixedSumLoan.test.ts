import { describe, it, expect } from 'vitest';
import {
  fixedSumFigures,
  monthlyRateFor,
  percentForWords,
  termFromTotal,
  MAX_TERM_MONTHS,
  PAYMENTS_BELOW_BORROWED,
} from './fixedSumLoan';

/**
 * A loan with its interest added in full at the start (car finance). Every
 * figure invented, and each expected one worked out by hand beside it.
 */

const figuresOf = (borrowed: number, monthlyPayment: number, termMonths: number) => {
  const answer = fixedSumFigures({ borrowed, monthlyPayment, termMonths });
  if (!answer.ok) throw new Error(answer.reason);
  return answer.figures;
};

describe('fixedSumFigures', () => {
  it('50,000 borrowed, 60 payments of 1,000: 10,000 interest, 4% flat, about 7.7% APR', () => {
    // 60 x 1,000 = 60,000; 60,000 - 50,000 = 10,000; 10,000 / 50,000 / 5 years = 4%.
    // The monthly rate solving 50,000 = 1,000 x (1 - (1+i)^-60) / i is 0.6183%,
    // and (1.006183)^12 - 1 = 7.6777%.
    const figures = figuresOf(50_000, 1_000, 60);
    expect(figures.totalToRepay).toBe(60_000);
    expect(figures.interest).toBe(10_000);
    expect(figures.flatRatePercent).toBe(4);
    expect(figures.aprPercent).toBeCloseTo(7.6777, 3);
    expect(percentForWords(figures.aprPercent)).toBe('7.7%');
    expect(percentForWords(figures.flatRatePercent)).toBe('4%');
  });

  it('0% finance: the payments are what was borrowed, so no interest and no rate', () => {
    // 24 x 500 = 12,000 = what was borrowed.
    expect(figuresOf(12_000, 500, 24)).toEqual({
      borrowed: 12_000, monthlyPayment: 500, termMonths: 24,
      totalToRepay: 12_000, interest: 0, flatRatePercent: 0, aprPercent: 0,
    });
  });

  it('a textbook loan: 1,000 at 1% a month is 12 payments of 88.85, an APR of 12.68%', () => {
    // 1,000 x 0.01 / (1 - 1.01^-12) = 88.8488, rounded to 88.85; (1.01)^12 - 1 = 12.6825%.
    // The rounding up of the payment puts the solved rate a hair above 1%.
    const figures = figuresOf(1_000, 88.85, 12);
    expect(figures.totalToRepay).toBe(1_066.2);
    expect(figures.interest).toBe(66.2);
    expect(figures.flatRatePercent).toBeCloseTo(6.62, 4);
    expect(figures.aprPercent).toBeCloseTo(12.6854, 3);
  });

  it('10,000 borrowed over 36 payments of 300: 800 interest, 2.67% flat, about 5.2% APR', () => {
    // 36 x 300 = 10,800; 800 / 10,000 / 3 years = 2.6667%.
    const figures = figuresOf(10_000, 300, 36);
    expect(figures.interest).toBe(800);
    expect(figures.flatRatePercent).toBeCloseTo(2.6667, 4);
    expect(figures.aprPercent).toBeCloseTo(5.184, 2);
  });

  it('refuses, in words, payments that come to less than was borrowed', () => {
    expect(fixedSumFigures({ borrowed: 50_000, monthlyPayment: 800, termMonths: 60 }))
      .toEqual({ ok: false, reason: PAYMENTS_BELOW_BORROWED });
  });

  it('refuses a term outside 1 to 600 whole months, and figures of nothing', () => {
    for (const termMonths of [0, 601, 12.5]) {
      const answer = fixedSumFigures({ borrowed: 1_000, monthlyPayment: 100, termMonths });
      expect(answer.ok, String(termMonths)).toBe(false);
    }
    expect(fixedSumFigures({ borrowed: 0, monthlyPayment: 100, termMonths: 12 }).ok).toBe(false);
    expect(fixedSumFigures({ borrowed: 1_000, monthlyPayment: 0, termMonths: 12 }).ok).toBe(false);
    expect(fixedSumFigures({ borrowed: 1_000, monthlyPayment: 100, termMonths: MAX_TERM_MONTHS }).ok).toBe(true);
  });

  it('gives the same answer every time it is asked', () => {
    const first = figuresOf(17_499.99, 389.17, 59);
    for (let run = 0; run < 3; run += 1) expect(figuresOf(17_499.99, 389.17, 59)).toEqual(first);
  });
});

describe('monthlyRateFor', () => {
  it('repays what was borrowed at the rate it finds', () => {
    const rate = monthlyRateFor(50_000, 1_000, 60);
    expect(rate).not.toBeNull();
    const i = rate?.toNumber() ?? 0;
    expect(1_000 * (1 - (1 + i) ** -60) / i).toBeCloseTo(50_000, 4);
  });

  it('is zero when the payments are what was borrowed, and none when they are less', () => {
    expect(monthlyRateFor(1_200, 100, 12)?.toNumber()).toBe(0);
    expect(monthlyRateFor(1_200, 99, 12)).toBeNull();
  });

  it('finds a rate far above the first guess', () => {
    // 100 borrowed, 12 payments of 50: about 49.9% a month.
    const i = monthlyRateFor(100, 50, 12)?.toNumber() ?? 0;
    expect(50 * (1 - (1 + i) ** -12) / i).toBeCloseTo(100, 4);
  });
});

describe('termFromTotal', () => {
  it('works out the number of payments from the total and the monthly payment', () => {
    expect(termFromTotal(60_000, 1_000)).toEqual({ ok: true, termMonths: 60 });
  });

  it('allows the last payment to be a penny out, and no more', () => {
    // 3 x 333.33 = 999.99: the last payment is 333.34.
    expect(termFromTotal(1_000, 333.33)).toEqual({ ok: true, termMonths: 3 });
    expect(termFromTotal(1_000.02, 333.33).ok).toBe(false);
  });

  it('says so, in words, when the total is not a whole number of payments', () => {
    const answer = termFromTotal(60_500, 1_000);
    expect(answer).toEqual({
      ok: false,
      reason: 'The total to repay is not a whole number of monthly payments. Check both figures, or enter the number of payments instead.',
    });
  });

  it('refuses more than 600 payments and figures of nothing', () => {
    expect(termFromTotal(601, 1).ok).toBe(false);
    expect(termFromTotal(0, 100).ok).toBe(false);
    expect(termFromTotal(100, 0).ok).toBe(false);
  });
});
