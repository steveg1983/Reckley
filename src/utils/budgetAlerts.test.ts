import { describe, expect, it } from 'vitest';
import { alertPeriodWords, parseBudgetAlertView } from './budgetAlerts';

const window = (start: Date, end: Date) => ({ start, end });
const year = window(new Date(2026, 0, 1), new Date(2026, 11, 31, 23, 59, 59, 999));

describe('alertPeriodWords', () => {
  it('says this month for a month’s share of a longer budget', () => {
    expect(alertPeriodWords({ view: 'month', start: new Date(2026, 9, 1), end: new Date(2026, 9, 31) }, year)).toBe('this month');
  });

  it('names the whole period, and says so far when it is not all counted', () => {
    expect(alertPeriodWords({ view: 'period', ...year }, year)).toBe('this year');
    expect(alertPeriodWords({ view: 'toDate', ...year }, year)).toBe('so far this year');
  });

  it.each([
    ['this week', new Date(2026, 9, 5), new Date(2026, 9, 11, 23, 59, 59, 999)],
    ['this month', new Date(2026, 9, 1), new Date(2026, 9, 31, 23, 59, 59, 999)],
    ['this quarter', new Date(2026, 9, 1), new Date(2026, 11, 31, 23, 59, 59, 999)],
    ['this budget year', new Date(2026, 9, 1), new Date(2027, 8, 30, 23, 59, 59, 999)],
    ['this budget period', new Date(2026, 9, 1), new Date(2026, 10, 11, 23, 59, 59, 999)],
  ])('%s', (words, start, end) => {
    expect(alertPeriodWords({ view: 'period', start, end }, window(start, end))).toBe(words);
  });
});

describe('parseBudgetAlertView', () => {
  it('reads a choice, and nothing else as "the same as the Budget page"', () => {
    expect(parseBudgetAlertView('month')).toBe('month');
    expect(parseBudgetAlertView('')).toBeNull();
    expect(parseBudgetAlertView(undefined)).toBeNull();
  });
});
