import { describe, it, expect } from 'vitest';
import { addDays, addMonths, daysBetween, expectedTotal, NOTHING_EXPECTED, selectExpectedItems, type ExpectedSourceTransaction } from './expectedItems';
import { detectRecurring, normalisePayeeKey } from './recurringDetection';
import { dayOf } from './plWindow';
import { recurringAnswerKey } from './suggestionDismissals';
import { todayIsoDay } from './futureDate';
import { compareText } from './localeFormat';

/**
 * What is expected (owner, 1-2 Dec 2026). Every payee and figure invented:
 * the repo is public.
 */

const ACCOUNT = 'acc-current';
const TODAY = '2026-12-02';

/** A local calendar date, the way the app holds a row's date. */
const on = (day: string): Date => {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(y, m - 1, d);
};

/** `count` monthly payments, the latest on `lastDay`, oldest first. */
const monthly = (
  description: string,
  amounts: number | number[],
  lastDay: string,
  count: number,
  accountId = ACCOUNT
): ExpectedSourceTransaction[] => {
  const dayOfMonth = Number(lastDay.slice(8, 10));
  return Array.from({ length: count }, (_, i) => {
    const amount = Array.isArray(amounts) ? amounts[i] : amounts;
    return {
      accountId,
      description,
      amount,
      date: on(addMonths(lastDay, i - (count - 1), dayOfMonth)),
      type: amount < 0 ? 'expense' : 'income',
      category: 'cat-bills',
    };
  });
};

const confirm = (description: string, direction: 'in' | 'out' = 'out', accountId = ACCOUNT): string =>
  recurringAnswerKey(accountId, direction, normalisePayeeKey(description));

const select = (
  transactions: ExpectedSourceTransaction[],
  confirmed: string[],
  today = TODAY,
  until = addDays(TODAY, 30)
) => selectExpectedItems({ transactions, confirmedKeys: new Set(confirmed), today, until, accountId: ACCOUNT, compareLabels: compareText });

describe('calendar-day arithmetic', () => {
  it('adds days and counts them through local dates', () => {
    expect(addDays('2026-12-30', 3)).toBe('2027-01-02');
    // Across the October clock change, still whole days.
    expect(addDays('2026-10-24', 2)).toBe('2026-10-26');
    expect(daysBetween('2026-10-24', '2026-10-26')).toBe(2);
    expect(daysBetween('2026-12-02', '2026-11-24')).toBe(-8);
  });

  it('steps months on the same day, clamped to a short month', () => {
    expect(addMonths('2027-01-31', 1, 31)).toBe('2027-02-28');
    expect(addMonths('2027-02-28', 1, 31)).toBe('2027-03-31');
  });
});

describe('selectExpectedItems: the states', () => {
  it('an occurrence after today is upcoming, and one today is due', () => {
    const items = select(
      [...monthly('STREAMFLIX', -10.99, '2026-11-20', 6), ...monthly('GYM CLUB', -30, '2026-11-02', 6)],
      [confirm('STREAMFLIX'), confirm('GYM CLUB')]
    );
    expect(items.expected.map(i => [i.label, i.date, i.state])).toEqual([
      ['GYM CLUB', '2026-12-02', 'due'],
      ['STREAMFLIX', '2026-12-20', 'upcoming'],
    ]);
    expect(items.dropped).toEqual([]);
    expect(items.patternCount).toBe(2);
  });

  it('seven days unseen is late, and still expected', () => {
    const items = select(monthly('WATER CO', -40, '2026-10-25', 6), [confirm('WATER CO')]);
    expect(items.expected.map(i => [i.date, i.state])).toEqual([
      ['2026-11-25', 'late'],
      ['2026-12-25', 'upcoming'],
    ]);
  });

  it('eight days unseen is dropped, apart from the forecast, and later occurrences are kept', () => {
    const items = select(monthly('WATER CO', -40, '2026-10-24', 6), [confirm('WATER CO')]);
    expect(items.dropped.map(i => [i.date, i.state])).toEqual([['2026-11-24', 'dropped']]);
    expect(items.expected.map(i => [i.date, i.state])).toEqual([['2026-12-24', 'upcoming']]);
  });

  it('a payment that arrived late counts as seen, and is not expected again', () => {
    const transactions = [
      ...monthly('WATER CO', -40, '2026-10-25', 6),
      { accountId: ACCOUNT, description: 'WATER CO', amount: -40, date: on('2026-11-28'), type: 'expense', category: 'cat-bills' },
    ];
    const items = select(transactions, [confirm('WATER CO')]);
    // Nothing late; the rhythm now steps on from the payment that arrived.
    expect(items.expected.map(i => [i.date, i.state])).toEqual([['2026-12-28', 'upcoming']]);
  });

  it('a real row entered ahead for the payment means it is not expected twice', () => {
    const transactions = [
      ...monthly('RENT', -900, '2026-11-20', 6),
      { accountId: ACCOUNT, description: 'RENT', amount: -900, date: on('2026-12-20'), type: 'expense', category: 'cat-bills' },
    ];
    const items = select(transactions, [confirm('RENT')], TODAY, '2027-01-31');
    expect(items.expected.map(i => i.date)).toEqual(['2027-01-20']);
  });

  it('a stopped pattern projects nothing, confirmed or not', () => {
    const items = select(monthly('OLD MAGAZINE', -5, '2026-07-15', 6), [confirm('OLD MAGAZINE')], TODAY, '2027-06-30');
    expect(items).toEqual(NOTHING_EXPECTED);
  });

  it('an unconfirmed pattern projects nothing: an opinion is never expected', () => {
    const items = select(monthly('STREAMFLIX', -10.99, '2026-11-20', 6), []);
    expect(items).toEqual(NOTHING_EXPECTED);
  });

  it('reads one account only', () => {
    const items = select(
      monthly('STREAMFLIX', -10.99, '2026-11-20', 6, 'acc-other'),
      [confirm('STREAMFLIX', 'out', 'acc-other')]
    );
    expect(items.patternCount).toBe(0);
  });

  it('stands on the LOCAL day it is handed: today late at night is still today', () => {
    const lateTonight = new Date(2026, 11, 2, 23, 30);
    const items = select(monthly('GYM CLUB', -30, '2026-11-02', 6), [confirm('GYM CLUB')], todayIsoDay(lateTonight));
    expect(items.expected[0]).toMatchObject({ date: '2026-12-02', state: 'due' });
  });
});

describe('selectExpectedItems: the amount', () => {
  it('a steady pattern is forecast at its figure, signed the app way', () => {
    const [item] = select(monthly('STREAMFLIX', -10.99, '2026-11-20', 6), [confirm('STREAMFLIX')]).expected;
    expect(item).toMatchObject({ amount: -10.99, about: false, direction: 'out', cadence: 'monthly' });
  });

  it('income is positive', () => {
    const [item] = select(monthly('EMPLOYER PAYROLL', 2500, '2026-11-28', 6), [confirm('EMPLOYER PAYROLL', 'in')]).expected;
    expect(item).toMatchObject({ amount: 2500, direction: 'in', date: '2026-12-28' });
  });

  it('a varying confirmed pattern is forecast at the median of its last six payments, about', () => {
    // Seven payments; the oldest (90) is outside the last six. Those six
    // sorted: 47 49 52 55 58 61, so the median is (52 + 55) / 2.
    const transactions = monthly('ENERGY CO', [-90, -55, -47, -61, -52, -58, -49], '2026-11-20', 7);
    const [item] = select(transactions, [confirm('ENERGY CO')]).expected;
    expect(item).toMatchObject({ amount: -53.5, about: true });
  });

  it('a price rise carries forward once the new figure has repeated', () => {
    const transactions = monthly('STREAMFLIX', [-10.99, -10.99, -10.99, -10.99, -12.99, -12.99], '2026-11-20', 6);
    const [item] = select(transactions, [confirm('STREAMFLIX')]).expected;
    expect(item).toMatchObject({ amount: -12.99, date: '2026-12-20' });
  });

  it('the first payment at a new price is the payment: seen, and the old figure stands until it repeats', () => {
    const transactions = monthly('STREAMFLIX', [-10.99, -10.99, -10.99, -10.99, -10.99, -12.99], '2026-11-20', 6);
    const items = select(transactions, [confirm('STREAMFLIX')]);
    // The 20 Nov payment at the new price met its occurrence, so nothing is
    // late; 20 Dec is forecast at the run's figure.
    expect(items.dropped).toEqual([]);
    expect(items.expected.map(i => [i.date, i.amount, i.state])).toEqual([['2026-12-20', -10.99, 'upcoming']]);
  });

  it('totals in Decimal, to the penny', () => {
    expect(expectedTotal([{ amount: -0.1 }, { amount: -0.2 }, { amount: 0.3 }])).toBe(0);
    expect(expectedTotal([{ amount: -10.99 }, { amount: -0.01 }])).toBe(-11);
  });
});

describe('one answer for the next date (owner, 2 Dec 2026)', () => {
  it('the first occurrence walked is exactly the pattern nextExpected, which the report shows', () => {
    // 5 Jun to 5 Nov: a median of 31 days, which the old median step put on
    // 6 Dec in the report while the register said 5 Dec.
    const transactions = monthly('WATER CO', -40, '2026-11-05', 6);
    const [detection] = detectRecurring(transactions, on(TODAY));
    const [first] = select(transactions, [confirm('WATER CO')]).expected;
    expect(first.date).toBe('2026-12-05');
    expect(detection.nextExpected && dayOf(detection.nextExpected)).toBe(first.date);
  });
});
