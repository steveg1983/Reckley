import { describe, it, expect } from 'vitest';
import { loanPayoff, type LoanPayment } from './loanPayoff';

/**
 * The payoff estimate for a loan: daily interest on what is owed, added once
 * a month on the monthly anniversary of today; only money in is a payment.
 * Every figure invented, and each expected one worked out by hand beside it.
 */

const TODAY = '2026-12-03';

/** One payment a month from next month, on today's day of the month. */
const monthly = (amount: number, count: number): LoanPayment[] =>
  Array.from({ length: count }, (_, index) => {
    const month = 12 + index + 1; // December is 12, so the first is January
    const year = 2026 + Math.floor((month - 1) / 12);
    return { date: `${year}-${String(((month - 1) % 12) + 1).padStart(2, '0')}-03`, amount };
  });

describe('loanPayoff', () => {
  it('at no interest, is paid off by the payment that brings it to nothing', () => {
    expect(loanPayoff({
      owed: 1200, annualRatePercent: 0, payments: monthly(100, 24), today: TODAY, until: '2030-12-03',
    })).toEqual({ status: 'paid-off', payoffDate: '2027-12-03', paymentCount: 12, finalPayment: 100, interest: 0 });
  });

  it('adds a month of daily interest before the first payment is taken off', () => {
    // 3 Dec to 3 Jan is 31 days: 1000 x 12% x 31/365 = 10.19, charged on 3 Jan.
    // 1000 is paid, leaving 10.19. 3 Jan to 3 Feb is 31 days: 10.19 x 12% x 31/365 = 0.10.
    expect(loanPayoff({
      owed: 1000, annualRatePercent: 12, payments: monthly(1000, 6), today: TODAY, until: '2030-12-03',
    })).toEqual({ status: 'paid-off', payoffDate: '2027-02-03', paymentCount: 2, finalPayment: 10.29, interest: 10.29 });
  });

  it('a payment between charging days settles the interest built up since the last one', () => {
    // Ten days at 12% on 1000: 1000 x 12% x 10/365 = 3.29, not yet charged.
    expect(loanPayoff({
      owed: 1000, annualRatePercent: 12, payments: [{ date: '2026-12-13', amount: 2000 }], today: TODAY, until: '2027-12-03',
    })).toEqual({ status: 'paid-off', payoffDate: '2026-12-13', paymentCount: 1, finalPayment: 1003.29, interest: 3.29 });
  });

  it('the last payment is what is left and no more', () => {
    const answer = loanPayoff({
      owed: 250, annualRatePercent: 0, payments: monthly(100, 12), today: TODAY, until: '2030-12-03',
    });
    expect(answer).toMatchObject({ status: 'paid-off', paymentCount: 3, finalPayment: 50, payoffDate: '2027-03-03' });
  });

  it('says so when the payments do not cover the interest', () => {
    // 100,000 at 12% is about 1,000 a month of interest; 500 a month loses ground.
    const answer = loanPayoff({
      owed: 100_000, annualRatePercent: 12, payments: monthly(500, 12), today: TODAY, until: '2027-12-03',
    });
    expect(answer.status).toBe('not-paid-off');
    if (answer.status !== 'not-paid-off') return;
    expect(answer.reducing).toBe(false);
    expect(answer.owedAtEnd).toBeGreaterThan(100_000);
    // What is owed at the end is the opening, plus the interest, less the twelve payments.
    expect(answer.owedAtEnd).toBeCloseTo(100_000 + answer.interest - 6000, 2);
  });

  it('is still owed, and going down, when the horizon ends first', () => {
    const answer = loanPayoff({
      owed: 10_000, annualRatePercent: 5, payments: monthly(200, 12), today: TODAY, until: '2027-12-03',
    });
    expect(answer.status).toBe('not-paid-off');
    if (answer.status !== 'not-paid-off') return;
    expect(answer.reducing).toBe(true);
    expect(answer.owedAtEnd).toBeCloseTo(10_000 + answer.interest - 2400, 2);
  });

  it('treats a payment that is late as arriving today, and one after the horizon as not there', () => {
    expect(loanPayoff({
      owed: 100, annualRatePercent: 10, payments: [{ date: '2026-11-28', amount: 100 }], today: TODAY, until: '2027-12-03',
    })).toEqual({ status: 'paid-off', payoffDate: TODAY, paymentCount: 1, finalPayment: 100, interest: 0 });

    expect(loanPayoff({
      owed: 100, annualRatePercent: 0, payments: [{ date: '2028-01-01', amount: 100 }], today: TODAY, until: '2027-12-03',
    })).toEqual({ status: 'no-payments' });
  });

  it('names no date with nothing expected in, and has nothing to say when nothing is owed', () => {
    expect(loanPayoff({ owed: 500, annualRatePercent: 5, payments: [], today: TODAY, until: '2030-12-03' }))
      .toEqual({ status: 'no-payments' });
    expect(loanPayoff({ owed: 0, annualRatePercent: 5, payments: monthly(100, 3), today: TODAY, until: '2030-12-03' }))
      .toEqual({ status: 'nothing-owed' });
    expect(loanPayoff({ owed: -20, annualRatePercent: 5, payments: monthly(100, 3), today: TODAY, until: '2030-12-03' }))
      .toEqual({ status: 'nothing-owed' });
  });

  it('charges on the month\'s last day when today\'s day does not exist in it', () => {
    // From 31 Jan the first charge is 28 Feb (28 days), not 3 March.
    // 1000 x 36.5% x 28/365 = 28.00 exactly.
    expect(loanPayoff({
      owed: 1000, annualRatePercent: 36.5, payments: [{ date: '2027-02-28', amount: 5000 }], today: '2027-01-31', until: '2028-01-31',
    })).toEqual({ status: 'paid-off', payoffDate: '2027-02-28', paymentCount: 1, finalPayment: 1028, interest: 28 });
  });

  it('agrees with the textbook repayment figure to within a few pounds over 25 years', () => {
    // 200,000 at 4.5% over 300 months: the standard formula gives 1,111.66 a month.
    // Daily interest charged monthly lands the last payment in the same month.
    const payments = monthly(1111.66, 310);
    const answer = loanPayoff({ owed: 200_000, annualRatePercent: 4.5, payments, today: TODAY, until: '2053-12-03' });
    expect(answer.status).toBe('paid-off');
    if (answer.status !== 'paid-off') return;
    expect(answer.paymentCount).toBeGreaterThanOrEqual(299);
    expect(answer.paymentCount).toBeLessThanOrEqual(302);
    // Total paid is the 200,000 and the interest, to the penny.
    const paid = 1111.66 * (answer.paymentCount - 1) + answer.finalPayment;
    expect(paid).toBeCloseTo(200_000 + answer.interest, 2);
  });
});
