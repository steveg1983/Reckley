import { describe, it, expect } from 'vitest';
import { estimateLoanPayoff, type LoanPayoffAccount, type LoanPayoffEstimateInput } from './loanPayoffEstimate';
import { recurringAnswerKey } from './suggestionDismissals';
import { compareText } from './localeFormat';
import type { ExpectedSourceTransaction } from './expectedItems';
import type { ExpectedPlanItem, ExpectedSay } from '../types';

/**
 * The payoff estimate for an account, from the one selector the forecast
 * reads. Every figure invented.
 */

const TODAY = '2026-12-03';

const loan: LoanPayoffAccount = { id: 'acc-loan', type: 'loan', balance: -1200, interestRate: 0 };

/** A monthly payment into the loan, made by hand, first due next month. */
const repayment = (pounds: number, over: Partial<ExpectedPlanItem> = {}): ExpectedPlanItem => ({
  id: 'item-repay', accountId: 'acc-loan', counterpartAccountId: null, description: 'Loan repayment',
  amountMinor: pounds * 100, direction: 'in', categoryId: null, firstDate: '2027-01-03', repeats: 'monthly', endsOn: null,
  ...over,
});

const run = (over: Partial<LoanPayoffEstimateInput> = {}) => estimateLoanPayoff({
  account: loan,
  transactions: [],
  confirmedKeys: new Set<string>(),
  handMade: [repayment(100)],
  says: [],
  today: TODAY,
  compareLabels: compareText,
  ...over,
});

describe('estimateLoanPayoff', () => {
  it('names the day the expected payments clear what is owed', () => {
    expect(run()).toEqual({
      method: 'reducing',
      rate: 0,
      payoff: { status: 'paid-off', payoffDate: '2027-12-03', paymentCount: 12, finalPayment: 100, interest: 0 },
    });
  });

  it('adds interest at the rate on the account', () => {
    const answer = run({ account: { ...loan, interestRate: 12 } });
    expect(answer).toMatchObject({ method: 'reducing', rate: 12 });
    expect(answer?.payoff.status).toBe('paid-off');
    if (answer?.payoff.status !== 'paid-off') return;
    expect(answer.payoff.paymentCount).toBe(13);
    expect(answer.payoff.interest).toBeGreaterThan(70);
    expect(answer.payoff.interest).toBeLessThan(90);
  });

  it('obeys a skipped payment: the loan is paid off a month later', () => {
    const skip: ExpectedSay = {
      id: 'say-1', accountId: 'acc-loan', patternSubject: null, expectedItemId: 'item-repay',
      occurrenceDate: '2027-03-03', say: 'skip', amountMinor: null,
    };
    const answer = run({ says: [skip] });
    expect(answer?.payoff).toMatchObject({ status: 'paid-off', payoffDate: '2028-01-03', paymentCount: 12 });
  });

  it('leaves out money expected OUT of the account: the rate is what models interest', () => {
    const charge = repayment(30, { id: 'item-charge', description: 'Interest charged', direction: 'out' });
    expect(run({ handMade: [repayment(100), charge] })?.payoff).toMatchObject({ status: 'paid-off', payoffDate: '2027-12-03' });
  });

  it('reads a transfer the owner confirmed as recurring as the payment', () => {
    // Four monthly transfers already made into the loan, on the 3rd.
    const paid: ExpectedSourceTransaction[] = ['2026-08-03', '2026-09-03', '2026-10-03', '2026-11-03'].map((date, index) => ({
      id: `t-${index}`, accountId: 'acc-loan', description: 'TRANSFER FROM CURRENT', amount: 150, date, type: 'transfer',
    }));
    const confirmed = new Set([recurringAnswerKey('acc-loan', 'in', 'transfer from current')]);
    const answer = run({ transactions: paid, confirmedKeys: confirmed, handMade: [] });
    expect(answer?.payoff.status).toBe('paid-off');
    if (answer?.payoff.status !== 'paid-off') return;
    // 1,200 at 150 a month is eight payments; today's, the 3rd, is the first.
    expect(answer.payoff.paymentCount).toBe(8);
    expect(answer.payoff.finalPayment).toBe(150);
  });

  it('says there is no date when nothing is expected in', () => {
    expect(run({ handMade: [] })?.payoff).toEqual({ status: 'no-payments' });
  });

  it('makes no estimate without a rate, on an account that is not money owed, or when nothing is owed', () => {
    expect(run({ account: { ...loan, interestRate: null } })).toBeNull();
    expect(run({ account: { ...loan, interestRate: undefined } })).toBeNull();
    expect(run({ account: { ...loan, type: 'savings' } })).toBeNull();
    expect(run({ account: { ...loan, type: 'credit' } })).toBeNull();
    expect(run({ account: { ...loan, balance: 0 } })).toBeNull();
    expect(run({ account: { ...loan, balance: 50 } })).toBeNull();
  });

  it('is made for a mortgage and a liability as for a loan', () => {
    expect(run({ account: { ...loan, type: 'mortgage' } })?.payoff.status).toBe('paid-off');
    expect(run({ account: { ...loan, type: 'liability' } })?.payoff.status).toBe('paid-off');
  });

  it('looks forty years ahead and no further', () => {
    // 1 a month against 1,200 owed is a hundred years.
    const answer = run({ handMade: [repayment(1)] });
    expect(answer?.payoff).toMatchObject({ status: 'not-paid-off', reducing: true, owedAtEnd: 720 });
  });
});

describe('estimateLoanPayoff, interest added in full at the start', () => {
  const carLoan: LoanPayoffAccount = {
    id: 'acc-loan', type: 'loan', balance: -1200, interestRate: null, interestMethod: 'added',
    loanAmountBorrowed: 1000, loanMonthlyPayment: 100, loanTermMonths: 12,
  };

  it('adds no interest on top, whatever rate is stored, and gives what the three figures come to', () => {
    const answer = run({ account: { ...carLoan, interestRate: 12 } });
    expect(answer).toEqual({
      method: 'added',
      statedMonthlyPayment: null,
      payoff: { status: 'paid-off', payoffDate: '2027-12-03', paymentCount: 12, finalPayment: 100, interest: 0 },
      figures: expect.objectContaining({ totalToRepay: 1200, interest: 200, flatRatePercent: 20 }),
    });
  });

  it('with nothing expected in, uses the monthly payment entered, from a month today', () => {
    const answer = run({ account: { ...carLoan, loanMonthlyPayment: 300 }, handMade: [] });
    // 1,200 at 300 a month: 3 Jan, 3 Feb, 3 Mar, 3 Apr.
    expect(answer).toMatchObject({
      method: 'added',
      statedMonthlyPayment: 300,
      payoff: { status: 'paid-off', payoffDate: '2027-04-03', paymentCount: 4, finalPayment: 300 },
    });
  });

  it('prefers what is expected in over the payment entered', () => {
    const answer = run({ account: { ...carLoan, loanMonthlyPayment: 300 } });
    expect(answer).toMatchObject({ statedMonthlyPayment: null, payoff: { paymentCount: 12 } });
  });

  it('with nothing expected and no payment entered, says there is no date', () => {
    const answer = run({ account: { ...carLoan, loanMonthlyPayment: null }, handMade: [] });
    expect(answer).toMatchObject({ method: 'added', payoff: { status: 'no-payments' }, figures: null });
  });

  it('gives no figures until all three are known, and none that cannot all be right', () => {
    expect(run({ account: { ...carLoan, loanTermMonths: null } })).toMatchObject({ figures: null });
    expect(run({ account: { ...carLoan, loanMonthlyPayment: 50 } })).toMatchObject({ figures: null });
  });

  it('reads a rate with the method not said as added as it goes', () => {
    expect(run({ account: { ...loan, interestRate: 5, interestMethod: null } })?.method).toBe('reducing');
    expect(run({ account: { ...loan, interestRate: 5, interestMethod: 'reducing' } })?.method).toBe('reducing');
    expect(run({ account: { ...loan, interestRate: null, interestMethod: 'reducing' } })).toBeNull();
  });
});
