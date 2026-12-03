import { describe, it, expect } from 'vitest';
import { forecastBalance, lowestPointLabelSide, type ForecastAccount, type ForecastTransaction } from './balanceForecast';
import type { ExpectedItem, ExpectedState } from './expectedItems';
import { compareText } from './localeFormat';

/**
 * One account's forecast balance (owner, 1-2 Dec 2026). Every figure invented.
 */

const TODAY = '2026-12-02';
const UNTIL = '2026-12-31';

const on = (day: string): Date => {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(y, m - 1, d);
};

const current: ForecastAccount = { id: 'acc-1', type: 'current', openingBalance: 1000 };

const row = (day: string, amount: number, description = 'Shop'): ForecastTransaction =>
  ({ accountId: 'acc-1', description, amount, date: on(day) });

const item = (date: string, amount: number, state: ExpectedState, label = 'Bill', about = false): ExpectedItem => ({
  key: `k-${label}`, source: 'pattern', accountId: 'acc-1', date, label, amount, direction: amount < 0 ? 'out' : 'in',
  patternKey: `k-${label}`, itemId: null, kind: 'payment', counterpartAccountId: null, cadence: 'monthly', cadenceLabel: 'monthly',
  about, state, say: null, changedFrom: null,
});

const run = (overrides: Partial<Parameters<typeof forecastBalance>[0]> = {}) => forecastBalance({
  account: current,
  transactions: [],
  expected: [],
  pendingTotal: null,
  today: TODAY,
  until: UNTIL,
  compareLabels: compareText,
  ...overrides,
});

describe('forecastBalance: where it starts', () => {
  it('counts rows dated on or before today, and places future-dated real rows on their own dates', () => {
    const forecast = run({
      transactions: [row('2026-11-30', -100), row(TODAY, -50), row('2026-12-10', -200, 'Entered ahead'), row('2027-02-01', -999)],
    });
    expect(forecast.balanceToday).toBe(850);
    expect(forecast.startingBalance).toBe(850);
    expect(forecast.lines).toEqual([
      { date: '2026-12-10', dueDate: '2026-12-10', kind: 'entered', label: 'Entered ahead', amount: -200, about: false, balance: 650, expected: null },
    ]);
    expect(forecast.series[0]).toEqual({ date: TODAY, balance: 850 });
    expect(forecast.series.find(p => p.date === '2026-12-09')?.balance).toBe(850);
    expect(forecast.series.find(p => p.date === '2026-12-10')?.balance).toBe(650);
    // Beyond the horizon is not in the line at all.
    expect(forecast.series[forecast.series.length - 1]).toEqual({ date: UNTIL, balance: 650 });
  });

  it('adds the bank’s pending total, already in the app’s sign', () => {
    const forecast = run({ pendingTotal: -35.5 });
    expect(forecast.balanceToday).toBe(1000);
    expect(forecast.pendingTotal).toBe(-35.5);
    expect(forecast.startingBalance).toBe(964.5);
    expect(forecast.series[0].balance).toBe(964.5);
  });

  it('is one point per day, today to the horizon inclusive', () => {
    expect(run().series).toHaveLength(30);
  });
});

describe('forecastBalance: the expected items', () => {
  it('places a late item on today, keeps its own due date, and leaves out the dropped', () => {
    const forecast = run({
      expected: [
        item('2026-11-25', -40, 'late', 'Water'),
        item('2026-11-20', -500, 'dropped', 'Gone quiet'),
        item('2026-12-20', -10.99, 'upcoming', 'Streamflix'),
      ],
    });
    expect(forecast.lines.map(l => [l.date, l.dueDate, l.kind, l.label, l.balance])).toEqual([
      [TODAY, '2026-11-25', 'late', 'Water', 960],
      ['2026-12-20', '2026-12-20', 'expected', 'Streamflix', 949.01],
    ]);
    expect(forecast.series[0].balance).toBe(960);
  });

  it('carries the about flag through to the line', () => {
    const forecast = run({ expected: [item('2026-12-10', -53.5, 'upcoming', 'Energy', true)] });
    expect(forecast.lines[0]).toMatchObject({ about: true, amount: -53.5 });
  });

  it('finds the lowest point and its date, the earliest when it recurs', () => {
    const forecast = run({
      expected: [
        item('2026-12-05', -700, 'upcoming', 'Rent'),
        item('2026-12-15', 2000, 'upcoming', 'Salary'),
        item('2026-12-28', -1700, 'upcoming', 'Car'),
      ],
    });
    // 1000 → 300 on the 5th → 2300 → 600 on the 28th: lowest 300, on the 5th.
    expect(forecast.lowest).toEqual({ date: '2026-12-05', balance: 300 });
  });
});

describe('forecastBalance: the warning line', () => {
  it('a current account: the first day the forecast is below the line', () => {
    const forecast = run({
      account: { ...current, lowBalanceAlertEnabled: true, lowBalanceThreshold: 250 },
      expected: [item('2026-12-05', -700, 'upcoming', 'Rent'), item('2026-12-07', -100, 'upcoming', 'Phone')],
    });
    expect(forecast.warningLevel).toBe(250);
    expect(forecast.firstPastWarning).toBe('2026-12-07');
  });

  it('no line, no crossing', () => {
    const forecast = run({ expected: [item('2026-12-05', -2000, 'upcoming')] });
    expect(forecast.warningLevel).toBeNull();
    expect(forecast.firstPastWarning).toBeNull();
  });

  it('a card: owed money is negative, the line is at minus the threshold, and lowest is most owed', () => {
    const card: ForecastAccount = {
      id: 'acc-1', type: 'credit', openingBalance: -400, lowBalanceAlertEnabled: true, lowBalanceThreshold: 500,
    };
    const forecast = run({
      account: card,
      expected: [item('2026-12-10', -60, 'upcoming', 'Streaming'), item('2026-12-18', -80, 'upcoming', 'Software')],
    });
    expect(forecast.warningLevel).toBe(-500);
    // −400 → −460 on the 10th → −540 on the 18th: past −500 on the 18th.
    expect(forecast.firstPastWarning).toBe('2026-12-18');
    expect(forecast.lowest).toEqual({ date: '2026-12-18', balance: -540 });
  });

  it('a line already crossed today is crossed today', () => {
    const forecast = run({ account: { ...current, openingBalance: 50, lowBalanceAlertEnabled: true, lowBalanceThreshold: 100 } });
    expect(forecast.firstPastWarning).toBe(TODAY);
  });
});

describe('lowestPointLabelSide', () => {
  it('labels a low point late in the line on its left, so the plot edge cannot clip it', () => {
    const late = run({ expected: [item(UNTIL, -100, 'upcoming')] });
    expect(late.lowest.date).toBe(UNTIL);
    expect(lowestPointLabelSide(late)).toBe('left');
  });

  it('labels a low point early in the line on its right', () => {
    const early = run({ expected: [item(TODAY, -100, 'due'), item('2026-12-03', 200, 'upcoming')] });
    expect(early.lowest.date).toBe(TODAY);
    expect(lowestPointLabelSide(early)).toBe('right');
  });
});
