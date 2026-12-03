import { describe, it, expect } from 'vitest';
import {
  asksInterestRate,
  asksLoanTerms,
  draftFigures,
  loanTermUpdates,
  loanTermsDraftFrom,
  EMPTY_LOAN_TERMS_DRAFT,
  type LoanTermsDraft,
  type StoredLoanTerms,
} from './loanTermsForm';

/**
 * A loan's interest fields as typed and as saved, the one reading the
 * add-account form and Account Settings share. Every figure invented.
 */

const draft = (over: Partial<LoanTermsDraft>): LoanTermsDraft => ({ ...EMPTY_LOAN_TERMS_DRAFT, ...over });
const carFinance = draft({ interestMethod: 'added', borrowed: '12,000', monthlyPayment: '275', termMonths: '48' });

describe('which fields are asked', () => {
  it('asks the rate unless the interest was added at the start, and the terms only then', () => {
    expect(asksInterestRate('loan', '')).toBe(true);
    expect(asksInterestRate('mortgage', 'reducing')).toBe(true);
    expect(asksInterestRate('loan', 'added')).toBe(false);
    expect(asksLoanTerms('loan', 'added')).toBe(true);
    expect(asksLoanTerms('loan', 'reducing')).toBe(false);
    expect(asksInterestRate('savings', '')).toBe(false);
    expect(asksLoanTerms('credit', 'added')).toBe(false);
  });
});

describe('loanTermUpdates on a new account', () => {
  it('sends only what was said', () => {
    expect(loanTermUpdates('loan', EMPTY_LOAN_TERMS_DRAFT, null)).toEqual({ ok: true, updates: {} });
    expect(loanTermUpdates('loan', draft({ interestRate: '4.5' }), null)).toEqual({ ok: true, updates: { interestRate: 4.5 } });
    expect(loanTermUpdates('mortgage', draft({ interestMethod: 'reducing', interestRate: '0' }), null))
      .toEqual({ ok: true, updates: { interestMethod: 'reducing', interestRate: 0 } });
  });

  it('saves car finance as its three figures and the method', () => {
    expect(loanTermUpdates('loan', carFinance, null)).toEqual({
      ok: true,
      updates: { interestMethod: 'added', loanAmountBorrowed: 12000, loanMonthlyPayment: 275, loanTermMonths: 48 },
    });
  });

  it('works out the number of payments from the total to repay, and never stores the total', () => {
    const reading = loanTermUpdates('loan', draft({ ...carFinance, termMonths: '', totalToRepay: '13,200' }), null);
    expect(reading).toEqual({
      ok: true,
      updates: { interestMethod: 'added', loanAmountBorrowed: 12000, loanMonthlyPayment: 275, loanTermMonths: 48 },
    });
  });

  it('refuses, in words, figures that cannot all be right', () => {
    expect(loanTermUpdates('loan', draft({ ...carFinance, monthlyPayment: '200' }), null)).toMatchObject({
      ok: false, reason: expect.stringMatching(/^The payments come to less than was borrowed/),
    });
    expect(loanTermUpdates('loan', draft({ ...carFinance, totalToRepay: '13,000' }), null)).toMatchObject({ ok: false });
    expect(loanTermUpdates('loan', draft({ ...carFinance, totalToRepay: '13,200' }), null)).toMatchObject({ ok: true });
    expect(loanTermUpdates('loan', draft({ interestMethod: 'added', totalToRepay: '13,200' }), null)).toEqual({
      ok: false, reason: 'To work out the number of payments from the total, enter the monthly payment too.',
    });
    expect(loanTermUpdates('loan', draft({ ...carFinance, termMonths: '48.5' }), null)).toEqual({
      ok: false, reason: 'Enter the number of monthly payments as a whole number from 1 to 600.',
    });
    expect(loanTermUpdates('loan', draft({ ...carFinance, borrowed: '-5' }), null)).toMatchObject({ ok: false });
    expect(loanTermUpdates('loan', draft({ interestRate: '450' }), null)).toEqual({
      ok: false, reason: 'An interest rate is between 0 and 100.',
    });
  });

  it('takes a part of the figures: the monthly payment alone is enough to estimate from', () => {
    expect(loanTermUpdates('loan', draft({ interestMethod: 'added', monthlyPayment: '275' }), null))
      .toEqual({ ok: true, updates: { interestMethod: 'added', loanMonthlyPayment: 275 } });
  });

  it('asks nothing of an account that is not money owed', () => {
    expect(loanTermUpdates('current', draft({ interestRate: 'nonsense' }), null)).toEqual({ ok: true, updates: {} });
  });
});

describe('loanTermUpdates on a stored account', () => {
  const stored: StoredLoanTerms = {
    interestRate: 6.9, interestMethod: 'added', loanAmountBorrowed: 12000, loanMonthlyPayment: 275, loanTermMonths: 48,
  };

  it('sends nothing that did not change, so a save never depends on the columns', () => {
    expect(loanTermUpdates('loan', loanTermsDraftFrom(stored), stored)).toEqual({ ok: true, updates: {} });
  });

  it('keeps what is not on screen: switching to added as it goes leaves the three figures alone', () => {
    const reading = loanTermUpdates('loan', { ...loanTermsDraftFrom(stored), interestMethod: 'reducing' }, stored);
    expect(reading).toEqual({ ok: true, updates: { interestMethod: 'reducing' } });
  });

  it('clears a figure emptied with null, and the method with null when set back to not said', () => {
    const reading = loanTermUpdates('loan', { ...loanTermsDraftFrom(stored), termMonths: '' }, stored);
    expect(reading).toEqual({ ok: true, updates: { loanTermMonths: null } });
    const notSaid = loanTermUpdates('loan', { ...loanTermsDraftFrom(stored), interestMethod: '' }, stored);
    expect(notSaid).toEqual({ ok: true, updates: { interestMethod: null } });
  });
});

describe('loanTermsDraftFrom and draftFigures', () => {
  it('shows stored values, and blank for what was not said', () => {
    expect(loanTermsDraftFrom({ interestRate: 0, loanTermMonths: 60 })).toEqual(draft({ interestRate: '0', termMonths: '60' }));
    expect(loanTermsDraftFrom(null)).toEqual(EMPTY_LOAN_TERMS_DRAFT);
  });

  it('gives the figures once all three are known and agree', () => {
    expect(draftFigures(carFinance)).toMatchObject({ totalToRepay: 13200, interest: 1200 });
    expect(draftFigures(draft({ ...carFinance, termMonths: '' }))).toBeNull();
    expect(draftFigures(draft({ ...carFinance, monthlyPayment: '100' }))).toBeNull();
  });
});
