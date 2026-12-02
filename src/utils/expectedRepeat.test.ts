import { describe, it, expect } from 'vitest';
import {
  EXPECTED_REPEATS,
  expectedOccurrence,
  expectedOccurrencesBetween,
  expectedRepeatLabel,
  isExpectedRepeat,
} from './expectedRepeat';

/** How a hand-made expected item repeats (owner, 2 Dec 2026). */

describe('expectedOccurrence: one stepping rule', () => {
  it('the first occurrence is the first date, whatever the repeat', () => {
    for (const { value } of EXPECTED_REPEATS) expect(expectedOccurrence('2027-01-31', 0, value)).toBe('2027-01-31');
  });

  it('weekly, every 2 weeks and every 4 weeks step by whole days', () => {
    expect(expectedOccurrence('2027-01-01', 1, 'weekly')).toBe('2027-01-08');
    expect(expectedOccurrence('2027-01-01', 2, 'fortnightly')).toBe('2027-01-29');
    expect(expectedOccurrence('2027-01-01', 1, 'four-weekly')).toBe('2027-01-29');
    // Across the spring clock change, still whole days.
    expect(expectedOccurrence('2027-03-25', 1, 'weekly')).toBe('2027-04-01');
  });

  it('monthly keeps the day of the month, clamped to a short month, and never drifts', () => {
    expect(expectedOccurrence('2027-01-31', 1, 'monthly')).toBe('2027-02-28');
    expect(expectedOccurrence('2027-01-31', 2, 'monthly')).toBe('2027-03-31');
    expect(expectedOccurrence('2027-01-31', 3, 'monthly')).toBe('2027-04-30');
  });

  it('quarterly is three calendar months, yearly is a calendar year', () => {
    expect(expectedOccurrence('2027-01-31', 1, 'quarterly')).toBe('2027-04-30');
    expect(expectedOccurrence('2027-01-31', 2, 'quarterly')).toBe('2027-07-31');
    expect(expectedOccurrence('2028-02-29', 1, 'yearly')).toBe('2029-02-28');
  });

  it('an item that does not repeat has one date', () => {
    expect(expectedOccurrence('2027-01-10', 5, 'none')).toBe('2027-01-10');
  });
});

describe('expectedOccurrencesBetween', () => {
  it('lists the dates in the window, stopping at the end date', () => {
    expect(expectedOccurrencesBetween(
      { firstDate: '2027-01-15', repeats: 'monthly', endsOn: '2027-04-01' },
      '2027-01-01',
      '2027-12-31'
    )).toEqual(['2027-01-15', '2027-02-15', '2027-03-15']);
  });

  it('leaves out dates before the window and after it', () => {
    expect(expectedOccurrencesBetween(
      { firstDate: '2027-01-01', repeats: 'weekly', endsOn: null },
      '2027-01-10',
      '2027-01-31'
    )).toEqual(['2027-01-15', '2027-01-22', '2027-01-29']);
  });

  it('a one-off outside the window gives nothing, inside it gives its day', () => {
    const once = { firstDate: '2027-03-01', repeats: 'none' as const, endsOn: null };
    expect(expectedOccurrencesBetween(once, '2027-01-01', '2027-02-01')).toEqual([]);
    expect(expectedOccurrencesBetween(once, '2027-01-01', '2027-03-01')).toEqual(['2027-03-01']);
  });
});

describe('the words', () => {
  it('names each rhythm and knows its own values', () => {
    expect(expectedRepeatLabel('none')).toBe('once');
    expect(expectedRepeatLabel('fortnightly')).toBe('every 2 weeks');
    expect(isExpectedRepeat('quarterly')).toBe(true);
    expect(isExpectedRepeat('daily')).toBe(false);
  });
});
