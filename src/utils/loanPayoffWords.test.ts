import { describe, it, expect } from 'vitest';
import {
  addedInterestPayoffWords,
  fixedSumWords,
  interestLineCaption,
  loanPayoffWords,
  INTEREST_LINE_NAME,
  SETTLE_EARLY_WORDS,
  type LoanPayoffFormat,
} from './loanPayoffWords';

const format: LoanPayoffFormat = {
  money: amount => `£${amount.toFixed(2)}`,
  day: isoDay => `<${isoDay}>`,
  count: value => String(value),
};

describe('loanPayoffWords', () => {
  it('names the day, the payments and the interest, each as an estimate', () => {
    expect(loanPayoffWords(
      { status: 'paid-off', payoffDate: '2031-06-03', paymentCount: 54, finalPayment: 120.5, interest: 812.4 }, 6.9, format
    )).toEqual({
      headline: 'Paid off on <2031-06-03>, after 54 more payments.',
      detail: 'Interest from today to then: about £812.40. The last payment: about £120.50.',
      basis: 'An estimate at 6.9% a year, from what is owed today and the payments expected into this account. Your lender\'s own figures will differ a little.',
    });
  });

  it('says one payment as one, and no interest when the rate is nothing', () => {
    const words = loanPayoffWords(
      { status: 'paid-off', payoffDate: '2027-01-03', paymentCount: 1, finalPayment: 300, interest: 0 }, 0, format
    );
    expect(words?.headline).toBe('Paid off on <2027-01-03>, after 1 more payment.');
    expect(words?.detail).toBe('No interest at 0%. The last payment: £300.00.');
  });

  it('with nothing expected in, says why there is no date and what would give one', () => {
    const words = loanPayoffWords({ status: 'no-payments' }, 4.5, format);
    expect(words?.headline).toBe('No payoff date yet: nothing is expected into this account.');
    expect(words?.detail).toMatch(/^Confirm its regular payment on Recurring Payments, or add a payment/);
  });

  it('says so when the payments do not cover the interest', () => {
    const words = loanPayoffWords({ status: 'not-paid-off', owedAtEnd: 250000, interest: 90000, reducing: false }, 12, format);
    expect(words?.headline).toBe('The payments expected do not cover the interest at 12%, so what is owed is not going down.');
    expect(words?.detail).toBe('In 40 years it would be about £250000.00.');
  });

  it('says what is still owed when the horizon ends first', () => {
    const words = loanPayoffWords({ status: 'not-paid-off', owedAtEnd: 1200, interest: 500, reducing: true }, 3, format);
    expect(words?.headline).toBe('Not paid off in the next 40 years with the payments expected.');
    expect(words?.detail).toBe('Still owed then: about £1200.00.');
  });

  it('has nothing to say when nothing is owed', () => {
    expect(loanPayoffWords({ status: 'nothing-owed' }, 4.5, format)).toBeNull();
  });

  it('never uses a dash where a sentence would do', () => {
    const all = [
      loanPayoffWords({ status: 'no-payments' }, 4.5, format),
      loanPayoffWords({ status: 'not-paid-off', owedAtEnd: 1, interest: 1, reducing: true }, 4.5, format),
      loanPayoffWords({ status: 'paid-off', payoffDate: '2031-06-03', paymentCount: 2, finalPayment: 1, interest: 1 }, 4.5, format),
    ].flatMap(words => (words ? [words.headline, words.detail ?? '', words.basis] : []));
    expect(all.join(' ')).not.toMatch(/[—–]/);
  });
});

describe('a loan whose interest was added at the start', () => {
  it('names the day, adds no interest on top, and says why', () => {
    const words = addedInterestPayoffWords(
      { status: 'paid-off', payoffDate: '2029-04-03', paymentCount: 29, finalPayment: 210, interest: 0 }, null, format
    );
    expect(words).toEqual({
      headline: 'Paid off on <2029-04-03>, after 29 more payments.',
      detail: 'The last payment: about £210.00.',
      basis: 'An estimate from what is owed today and the payments expected into this account. The interest was added at the start, so it is already in what is owed and none is added on top.',
    });
  });

  it('says when it is using the monthly payment that was entered', () => {
    const words = addedInterestPayoffWords(
      { status: 'paid-off', payoffDate: '2027-02-03', paymentCount: 2, finalPayment: 250, interest: 0 }, 250, format
    );
    expect(words?.basis).toMatch(/^Nothing is expected into this account, so this uses the monthly payment you entered, £250\.00, from a month today\./);
  });

  it('with nothing expected and no payment entered, says what would give a date', () => {
    const words = addedInterestPayoffWords({ status: 'no-payments' }, null, format);
    expect(words?.detail).toMatch(/or enter the monthly payment in Account Settings/);
    expect(addedInterestPayoffWords({ status: 'nothing-owed' }, null, format)).toBeNull();
  });

  it('says what the figures come to, each "about"', () => {
    expect(fixedSumWords({
      borrowed: 50_000, monthlyPayment: 1_000, termMonths: 60,
      totalToRepay: 60_000, interest: 10_000, flatRatePercent: 4, aprPercent: 7.6777,
    }, format)).toEqual([
      '60 payments of £1000.00 come to about £60000.00, of which about £10000.00 is interest over the whole loan.',
      'That is a flat rate of about 4% a year, or about 7.7% APR.',
    ]);
  });

  it('says 0% finance plainly', () => {
    expect(fixedSumWords({
      borrowed: 12_000, monthlyPayment: 500, termMonths: 24,
      totalToRepay: 12_000, interest: 0, flatRatePercent: 0, aprPercent: 0,
    }, format)).toEqual(['24 payments of £500.00 repay £12000.00, what was borrowed: no interest is charged on this loan.']);
  });

  it('never uses a dash, and says what an early settlement does without naming a figure', () => {
    const all = [
      ...fixedSumWords({
        borrowed: 1, monthlyPayment: 1, termMonths: 2, totalToRepay: 2, interest: 1, flatRatePercent: 600, aprPercent: 1000,
      }, format),
      SETTLE_EARLY_WORDS,
      INTEREST_LINE_NAME,
      interestLineCaption(4.5),
      addedInterestPayoffWords({ status: 'no-payments' }, 100, format)?.basis ?? '',
    ];
    expect(all.join(' ')).not.toMatch(/[—–]/);
    expect(SETTLE_EARLY_WORDS).toBe('Settling early usually costs less than this balance: ask the lender for a settlement figure.');
    expect(interestLineCaption(4.5)).toBe('The dotted line adds interest at the 4.5% a year you entered, charged monthly. It is an estimate and is not in any balance.');
  });
});
