import { describe, it, expect } from 'vitest';
import { FORECAST_WARNING_DAYS, forecastWarningDay, type ForecastWarningInput } from './forecastWarning';
import { addDays } from './expectedItems';
import type { ForecastAccount } from './balanceForecast';
import type { ExpectedPlanItem, ExpectedSay } from '../types';
import { compareText } from './localeFormat';

/**
 * The Dashboard's forecast warning (owner, 3 Dec 2026): the first day in the
 * next thirty that an account's forecast goes past its warning line. Built
 * here from items made by hand, which need no pattern history. Every figure
 * invented.
 */

const TODAY = '2026-12-02';

const current: ForecastAccount = {
  id: 'acc-1', type: 'current', openingBalance: 1000, lowBalanceAlertEnabled: true, lowBalanceThreshold: 500,
};

const bill = (id: string, firstDate: string, pounds: number, accountId = 'acc-1'): ExpectedPlanItem => ({
  id, accountId, counterpartAccountId: null, description: `Bill ${id}`, amountMinor: pounds * 100,
  direction: 'out', categoryId: null, firstDate, repeats: 'none', endsOn: null,
});

const run = (overrides: Partial<ForecastWarningInput> = {}): string | null => forecastWarningDay({
  account: current,
  transactions: [],
  confirmedKeys: new Set<string>(),
  handMade: [],
  says: [],
  pendingTotal: null,
  today: TODAY,
  compareLabels: compareText,
  ...overrides,
});

describe('forecastWarningDay', () => {
  it('names the day the forecast first goes below the line', () => {
    expect(run({ handMade: [bill('a', '2026-12-20', 600)] })).toBe('2026-12-20');
  });

  it('names the FIRST day when the line is crossed and stays crossed', () => {
    // £700 after the 10th, £400 after the 15th, £100 after the 18th.
    expect(run({
      handMade: [bill('a', '2026-12-10', 300), bill('b', '2026-12-15', 300), bill('c', '2026-12-18', 300)],
    })).toBe('2026-12-15');
  });

  it('a forecast landing exactly ON the line is not past it; a penny more is', () => {
    expect(run({ handMade: [bill('a', '2026-12-10', 500)] })).toBeNull();
    expect(run({
      handMade: [bill('a', '2026-12-10', 500), { ...bill('b', '2026-12-11', 0), amountMinor: 1 }],
    })).toBe('2026-12-11');
  });

  it('looks thirty days ahead, today counted as day 0, and no further', () => {
    expect(FORECAST_WARNING_DAYS).toBe(30);
    expect(run({ handMade: [bill('a', addDays(TODAY, 30), 600)] })).toBe('2027-01-01');
    expect(run({ handMade: [bill('a', addDays(TODAY, 31), 600)] })).toBeNull();
  });

  it('counts a crossing on today itself, when the bank\'s pending items take it there', () => {
    expect(run({ handMade: [bill('a', '2026-12-20', 10)], pendingTotal: -600 })).toBe(TODAY);
  });

  it('says nothing for an account with no line, or with the line switched off', () => {
    const handMade = [bill('a', '2026-12-20', 600)];
    expect(run({ handMade, account: { ...current, lowBalanceAlertEnabled: false } })).toBeNull();
    expect(run({ handMade, account: { ...current, lowBalanceThreshold: null } })).toBeNull();
  });

  it('says nothing when nothing is expected on the account, whatever its real rows do', () => {
    // A real row dated ahead would take it below, but with nothing confirmed
    // or added the tab says "Nothing to forecast yet", and so does this.
    const ahead = { accountId: 'acc-1', description: 'Entered ahead', amount: -600, date: '2026-12-20', type: 'expense' };
    expect(run({ transactions: [ahead] })).toBeNull();
    // Nor does another account's item count.
    expect(run({ handMade: [bill('a', '2026-12-20', 600, 'acc-2')] })).toBeNull();
  });

  it('obeys the owner\'s say: a skipped occurrence is not counted', () => {
    const skip: ExpectedSay = {
      id: 'say-1', accountId: 'acc-1', patternSubject: null, expectedItemId: 'a',
      occurrenceDate: '2026-12-20', say: 'skip', amountMinor: null,
    };
    expect(run({ handMade: [bill('a', '2026-12-20', 600)], says: [skip] })).toBeNull();
  });

  it('reads a card\'s line as spending, crossed at minus the threshold', () => {
    const card: ForecastAccount = {
      id: 'card-1', type: 'credit', openingBalance: -800, lowBalanceAlertEnabled: true, lowBalanceThreshold: 1000,
    };
    expect(run({ account: card, handMade: [bill('a', '2026-12-12', 300, 'card-1')] })).toBe('2026-12-12');
    expect(run({ account: card, handMade: [bill('a', '2026-12-12', 100, 'card-1')] })).toBeNull();
  });
});
