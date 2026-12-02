import { afterEach, describe, expect, it } from 'vitest';
import {
  FUTURE_DATE_MESSAGE,
  futureDateRefusal,
  isAfterToday,
  isoDayIn,
  todayIsoDay,
  transactionDayOf,
} from './futureDate';

/**
 * The rule every entry point asks (owner, 1 to 2 Dec 2026): a transaction may
 * be dated today or earlier, never after. "Today" is injected throughout so
 * the boundary is tested on a fixed day, not on whatever day CI runs.
 */

const TODAY = '2026-12-02';

describe('isAfterToday', () => {
  it('allows today and refuses tomorrow, by the calendar day', () => {
    expect(isAfterToday('2026-12-02', TODAY)).toBe(false);
    expect(isAfterToday('2026-12-03', TODAY)).toBe(true);
    expect(isAfterToday('2026-12-01', TODAY)).toBe(false);
  });

  it('reads a stored Date by the day the ledger records it under', () => {
    // A transaction's Date is UTC midnight; the last millisecond of today is
    // still today, and midnight UTC tomorrow is tomorrow.
    expect(isAfterToday(new Date('2026-12-02T23:59:59.999Z'), TODAY)).toBe(false);
    expect(isAfterToday(new Date('2026-12-03T00:00:00.000Z'), TODAY)).toBe(true);
  });

  it('crosses a month and a year end', () => {
    expect(isAfterToday('2027-01-01', '2026-12-31')).toBe(true);
    expect(isAfterToday('2026-12-31', '2026-12-31')).toBe(false);
  });

  it('does not call an unreadable date "after today"', () => {
    expect(isAfterToday('not a date', TODAY)).toBe(false);
    expect(isAfterToday(new Date(Number.NaN), TODAY)).toBe(false);
    expect(isAfterToday(null, TODAY)).toBe(false);
  });
});

describe('futureDateRefusal', () => {
  it('refuses a new date after today with the one sentence', () => {
    expect(futureDateRefusal('2026-12-03', { today: TODAY })).toBe(FUTURE_DATE_MESSAGE);
    expect(futureDateRefusal('2026-12-02', { today: TODAY })).toBeNull();
  });

  it('lets a row already dated after today keep that date through an edit', () => {
    expect(futureDateRefusal('2026-12-25', { today: TODAY, unchangedFrom: new Date('2026-12-25T00:00:00Z') })).toBeNull();
    expect(futureDateRefusal('2026-12-25', { today: TODAY, unchangedFrom: '2026-12-25' })).toBeNull();
  });

  it('still refuses MOVING such a row to another day after today', () => {
    expect(futureDateRefusal('2026-12-26', { today: TODAY, unchangedFrom: '2026-12-25' })).toBe(FUTURE_DATE_MESSAGE);
  });
});

describe('todayIsoDay', () => {
  const originalTz = process.env.TZ;
  afterEach(() => {
    process.env.TZ = originalTz;
  });

  it('is the day where the user is, not the UTC day', () => {
    // 09:00 in Auckland (UTC+13) is still the previous day in UTC. Typing a
    // bank balance in the morning must not date it yesterday.
    const morningInAuckland = new Date(2026, 2, 31, 9, 0, 0);
    expect(todayIsoDay(morningInAuckland)).toBe('2026-03-31');
  });

  it('is already tomorrow at half past midnight in British Summer Time', () => {
    process.env.TZ = 'Europe/London';
    // 23:30 UTC on 30 June is 00:30 BST on 1 July.
    const instant = new Date(Date.UTC(2026, 5, 30, 23, 30));
    expect(instant.toISOString().slice(0, 10)).toBe('2026-06-30');
    expect(todayIsoDay(instant)).toBe('2026-07-01');
  });

  it('pads single-digit months and days', () => {
    expect(todayIsoDay(new Date(2026, 0, 5, 12, 0, 0))).toBe('2026-01-05');
  });
});

describe('isoDayIn', () => {
  it('names the London day whatever zone the server runs in', () => {
    // 23:30 UTC on 30 June is 1 July in London (BST) and still 30 June in UTC.
    const instant = new Date(Date.UTC(2026, 5, 30, 23, 30));
    expect(isoDayIn('Europe/London', instant)).toBe('2026-07-01');
    expect(isoDayIn('UTC', instant)).toBe('2026-06-30');
    // In winter London is on UTC.
    expect(isoDayIn('Europe/London', new Date(Date.UTC(2026, 11, 2, 23, 30)))).toBe('2026-12-02');
  });
});

describe('transactionDayOf', () => {
  it('reads the leading day of a string and the UTC day of a Date', () => {
    expect(transactionDayOf('2026-12-02')).toBe('2026-12-02');
    expect(transactionDayOf('2026-12-02T15:00:00Z')).toBe('2026-12-02');
    expect(transactionDayOf(new Date('2026-12-02T00:00:00Z'))).toBe('2026-12-02');
    expect(transactionDayOf('02/12/2026')).toBeNull();
  });
});
