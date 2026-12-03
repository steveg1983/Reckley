import { describe, it, expect } from 'vitest';
import { loanPayoffWords, type LoanPayoffFormat } from './loanPayoffWords';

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
