import { describe, it, expect } from 'vitest';
import { carriesInterestRate, interestRateForField, interestRateLabel, parseInterestRateInput } from './interestRate';

describe('parseInterestRateInput', () => {
  it('reads a rate as typed, with or without a percent sign', () => {
    expect(parseInterestRateInput('4.5')).toEqual({ ok: true, rate: 4.5 });
    expect(parseInterestRateInput(' 4.35 % ')).toEqual({ ok: true, rate: 4.35 });
    expect(parseInterestRateInput('.5')).toEqual({ ok: true, rate: 0.5 });
    expect(parseInterestRateInput('7.')).toEqual({ ok: true, rate: 7 });
    expect(parseInterestRateInput('100')).toEqual({ ok: true, rate: 100 });
    expect(parseInterestRateInput('3.1234')).toEqual({ ok: true, rate: 3.1234 });
  });

  it('blank is "not said", and zero is a real rate', () => {
    expect(parseInterestRateInput('')).toEqual({ ok: true, rate: null });
    expect(parseInterestRateInput('   ')).toEqual({ ok: true, rate: null });
    expect(parseInterestRateInput('0')).toEqual({ ok: true, rate: 0 });
  });

  it('refuses a rate outside 0 to 100, in words', () => {
    expect(parseInterestRateInput('100.0001')).toEqual({ ok: false, reason: 'An interest rate is between 0 and 100.' });
    expect(parseInterestRateInput('450')).toEqual({ ok: false, reason: 'An interest rate is between 0 and 100.' });
    expect(parseInterestRateInput('1000')).toEqual({ ok: false, reason: 'An interest rate is between 0 and 100.' });
  });

  it('refuses a fifth decimal place rather than round it', () => {
    expect(parseInterestRateInput('4.12345')).toEqual({ ok: false, reason: 'An interest rate can have up to four decimal places.' });
  });

  it('refuses what is not a plain number', () => {
    const reason = 'Enter the interest rate as a number, such as 4.5.';
    expect(parseInterestRateInput('four')).toEqual({ ok: false, reason });
    expect(parseInterestRateInput('-2')).toEqual({ ok: false, reason });
    expect(parseInterestRateInput('4,5')).toEqual({ ok: false, reason });
    expect(parseInterestRateInput('1e2')).toEqual({ ok: false, reason });
    expect(parseInterestRateInput('.')).toEqual({ ok: false, reason });
  });
});

describe('the rate on screen', () => {
  it('shows the stored rate with no trailing zeros, and blank when not said', () => {
    expect(interestRateForField(4.5)).toBe('4.5');
    expect(interestRateForField(0)).toBe('0');
    expect(interestRateForField(null)).toBe('');
    expect(interestRateForField(undefined)).toBe('');
  });

  it('writes it with a percent sign for a sentence', () => {
    expect(interestRateLabel(4.35)).toBe('4.35%');
  });
});

describe('carriesInterestRate', () => {
  it('is asked of money owed, and not of a card or money held', () => {
    expect(['loan', 'mortgage', 'liability'].every(carriesInterestRate)).toBe(true);
    expect(['credit', 'current', 'savings', 'investment', 'asset', 'cash', 'other', undefined].some(carriesInterestRate)).toBe(false);
  });
});
