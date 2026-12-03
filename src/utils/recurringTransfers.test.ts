import { describe, it, expect } from 'vitest';
import { detectRecurring, normalisePayeeKey } from './recurringDetection';
import { recurringAnswerKey } from './suggestionDismissals';
import { confirmedRecurringPatterns } from './confirmedRecurring';
import { patternFigures, selectExpectedItems, type ExpectedSourceTransaction } from './expectedItems';
import { forecastBalance } from './balanceForecast';
import { compareText } from './localeFormat';

/**
 * Regular income and regular transfers reach the forecast (owner, 2 Dec 2026:
 * "a forecast balance that leaves out the salary and the card payments is
 * wrong"). Every payee and figure invented: the repo is public.
 */

const TODAY = '2026-12-02';
const UNTIL = '2026-12-31';
const NOW = new Date(2026, 11, 2);

const D = (y: number, m: number, d: number): Date => new Date(y, m - 1, d);

/** Six months, June to November 2026, on `day`. */
const months = Array.from({ length: 6 }, (_, i) => i);

const salary = (): ExpectedSourceTransaction[] => months.map(i => ({
  id: `pay-${i}`, accountId: 'acc-current', description: 'EMPLOYER PAYROLL',
  amount: 2500, date: D(2026, 6 + i, 25), type: 'income', category: 'cat-salary',
}));

/** A linked standing order, current to saver, £200 on the 10th... */
const standingOrder = (): ExpectedSourceTransaction[] => months.flatMap(i => [
  { id: `so-out-${i}`, accountId: 'acc-current', description: 'TO SAVER', amount: -200,
    date: D(2026, 6 + i, 10), type: 'transfer', linkedTransferId: `so-in-${i}` },
  { id: `so-in-${i}`, accountId: 'acc-saver', description: 'TO SAVER', amount: 200,
    date: D(2026, 6 + i, 10), type: 'transfer', linkedTransferId: `so-out-${i}` },
]);

/** ...and a linked card payment whose amount changes every month. */
const cardPayment = (): ExpectedSourceTransaction[] => [410, 380, 455, 300, 520, 395].flatMap((amount, i) => [
  { id: `cp-out-${i}`, accountId: 'acc-current', description: 'CARD PAYMENT', amount: -amount,
    date: D(2026, 6 + i, 18), type: 'transfer', linkedTransferId: `cp-in-${i}` },
  { id: `cp-in-${i}`, accountId: 'acc-card', description: 'CARD PAYMENT', amount,
    date: D(2026, 6 + i, 18), type: 'transfer', linkedTransferId: `cp-out-${i}` },
]);

const key = (accountId: string, direction: 'in' | 'out', description: string): string =>
  recurringAnswerKey(accountId, direction, normalisePayeeKey(description));

const expectedFor = (transactions: ExpectedSourceTransaction[], confirmed: string[], accountId: string) =>
  selectExpectedItems({ transactions, confirmedKeys: new Set(confirmed), today: TODAY, until: UNTIL, accountId, compareLabels: compareText });

const forecastFor = (transactions: ExpectedSourceTransaction[], confirmed: string[], accountId: string, openingBalance: number) =>
  forecastBalance({
    account: { id: accountId, type: accountId === 'acc-card' ? 'credit' : 'current', openingBalance },
    transactions,
    expected: expectedFor(transactions, confirmed, accountId).expected,
    pendingTotal: null,
    today: TODAY,
    until: UNTIL,
    compareLabels: compareText,
  });

describe('regular income in the forecast', () => {
  it('a confirmed salary is expected and raises the line on its date', () => {
    const transactions = salary();
    const confirmed = [key('acc-current', 'in', 'EMPLOYER PAYROLL')];
    const [item] = expectedFor(transactions, confirmed, 'acc-current').expected;
    expect(item).toMatchObject({ date: '2026-12-25', amount: 2500, direction: 'in', kind: 'payment' });

    const forecast = forecastFor(transactions, confirmed, 'acc-current', 0);
    const day = (date: string): number | undefined => forecast.series.find(p => p.date === date)?.balance;
    expect(day('2026-12-24')).toBe(15000);
    expect(day('2026-12-25')).toBe(17500);
  });
});

describe('regular transfers in the forecast', () => {
  const both = (): ExpectedSourceTransaction[] => [...standingOrder(), ...cardPayment()];

  it('a transfer lowers the source account and raises the destination on the same date', () => {
    const confirmed = [key('acc-current', 'out', 'TO SAVER')];
    const out = forecastFor(both(), confirmed, 'acc-current', 5000);
    const into = forecastFor(both(), confirmed, 'acc-saver', 0);
    const line = (forecast: typeof out) => forecast.lines.map(l => [l.date, l.label, l.amount]);
    expect(line(out)).toEqual([['2026-12-10', 'TO SAVER', -200]]);
    expect(line(into)).toEqual([['2026-12-10', 'TO SAVER', 200]]);
  });

  it('one confirmation covers both legs of a linked pair, from either side', () => {
    // Confirmed on the CARD's side only: the current account still expects it.
    const confirmed = [key('acc-card', 'in', 'CARD PAYMENT')];
    const current = expectedFor(both(), confirmed, 'acc-current').expected;
    const card = expectedFor(both(), confirmed, 'acc-card').expected;
    expect(current.map(i => [i.date, i.label, i.kind])).toEqual([['2026-12-18', 'CARD PAYMENT', 'transfer']]);
    expect(card.map(i => [i.date, i.label, i.kind])).toEqual([['2026-12-18', 'CARD PAYMENT', 'transfer']]);
  });

  it('a card payment that varies is about the median of its last six, on both sides', () => {
    // 300 380 395 410 455 520: the median is (395 + 410) / 2.
    const confirmed = [key('acc-current', 'out', 'CARD PAYMENT')];
    const [current] = expectedFor(both(), confirmed, 'acc-current').expected;
    const [card] = expectedFor(both(), confirmed, 'acc-card').expected;
    expect(current).toMatchObject({ amount: -402.5, about: true });
    expect(card).toMatchObject({ amount: 402.5, about: true });
  });

  it('the figure the Recurring Payments page shows is the one the forecast uses', () => {
    const transactions = both();
    const patterns = detectRecurring(transactions, NOW).filter(d => d.description === 'CARD PAYMENT');
    const figures = patternFigures(patterns, transactions);
    const [current] = expectedFor(transactions, [key('acc-current', 'out', 'CARD PAYMENT')], 'acc-current').expected;
    for (const pattern of patterns) expect(figures.get(pattern.key)?.toNumber()).toBe(402.5);
    expect(current.amount).toBe(-402.5);
  });

  it('an unlinked one-sided transfer still works on its own account', () => {
    const oneSided = standingOrder().filter(t => t.accountId === 'acc-current').map(t => ({ ...t, linkedTransferId: null }));
    const confirmed = [key('acc-current', 'out', 'TO SAVER')];
    const [found] = detectRecurring(oneSided, NOW);
    expect(found.counterpart).toBeNull();
    expect(expectedFor(oneSided, confirmed, 'acc-current').expected.map(i => [i.date, i.amount])).toEqual([['2026-12-10', -200]]);
  });

  it('an unconfirmed transfer is never expected', () => {
    expect(expectedFor(both(), [], 'acc-current').expected).toEqual([]);
  });

  it('a transfer that has already arrived this month is seen, not expected twice', () => {
    const transactions = [
      ...standingOrder(),
      { id: 'so-out-dec', accountId: 'acc-current', description: 'TO SAVER', amount: -200,
        date: D(2026, 12, 1), type: 'transfer', linkedTransferId: 'so-in-dec' },
    ];
    const items = expectedFor(transactions, [key('acc-current', 'out', 'TO SAVER')], 'acc-current');
    expect(items.expected).toEqual([]);
    expect(items.dropped).toEqual([]);
  });
});

describe('transfer detection keeps its own rules', () => {
  it('a varying transfer with no steady rhythm is not admitted unless vouched', () => {
    const days = [D(2026, 1, 3), D(2026, 1, 20), D(2026, 3, 14), D(2026, 3, 18), D(2026, 6, 2)];
    const rows = days.map((date, i) => ({
      id: `t-${i}`, accountId: 'acc-current', description: 'TO SAVER', amount: -(50 + i * 13), date, type: 'transfer',
    }));
    expect(detectRecurring(rows, NOW)).toHaveLength(0);
  });

  it('a transfer and a payment with the same wording are two patterns, and only the payment is a payment', () => {
    const rows: ExpectedSourceTransaction[] = months.flatMap(i => [
      { id: `p-${i}`, accountId: 'acc-current', description: 'ACME', amount: -20, date: D(2026, 6 + i, 5), type: 'expense' },
      { id: `t-${i}`, accountId: 'acc-current', description: 'ACME', amount: -50, date: D(2026, 6 + i, 9), type: 'transfer' },
    ]);
    expect(detectRecurring(rows, NOW).map(d => [d.kind, d.amount.toNumber()]).sort()).toEqual([
      ['payment', 20],
      ['transfer', 50],
    ]);
  });
});

describe('what confirmation feeds', () => {
  it('confirmedRecurringPatterns returns both legs of a pair confirmed on one', () => {
    const found = confirmedRecurringPatterns(standingOrder(), new Set([key('acc-saver', 'in', 'TO SAVER')]), NOW);
    expect(found.map(d => [d.accountId, d.direction, d.kind]).sort()).toEqual([
      ['acc-current', 'out', 'transfer'],
      ['acc-saver', 'in', 'transfer'],
    ]);
  });
});
