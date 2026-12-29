/** What a custom report's figures are. Every figure is invented; the repo is public. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  customReportService,
  type CategoryBreakdownRow,
  type PeriodComparison
} from '../customReportService';
import { budgetForRange, comparisonRanges } from '../reports/reportPeriods';
import { dayOf } from '../../utils/dayKey';
import type { Account, Budget, Category, CustomReport, ReportComponentType, Transaction, TransactionSplit } from '../../types';

const ACCOUNTS: Account[] = [
  { id: 'acc', name: 'Test Current', type: 'current', balance: 0, currency: 'GBP', lastUpdated: new Date(2026, 0, 1), openingBalance: 0 }
];

const CATEGORIES: Category[] = [
  { id: 'inc', name: 'Income', type: 'income', level: 'type', isSystem: true },
  { id: 'pay', name: 'Pay', type: 'income', level: 'detail', parentId: 'inc' },
  { id: 'food', name: 'Food', type: 'expense', level: 'sub' },
  { id: 'groceries', name: 'Groceries', type: 'expense', level: 'detail', parentId: 'food' },
  { id: 'eating-out', name: 'Eating out', type: 'expense', level: 'detail', parentId: 'food' },
  { id: 'home', name: 'Home', type: 'expense', level: 'detail' }
];

const spend = (id: string, day: string, amount: number, category: string): Transaction => ({
  id, date: new Date(`${day}T00:00:00.000Z`), amount: -amount, description: id, category, accountId: 'acc', type: 'expense', cleared: false
});

const split = (id: string, transactionId: string, category: string, amount: number, sortOrder: number): TransactionSplit => ({
  id, transactionId, category, amount, sortOrder
});

const budget = (over: Partial<Budget>): Budget => ({
  id: 'b', categoryId: 'food', amount: 100, period: 'monthly', isActive: true, spent: 0,
  createdAt: new Date(2026, 0, 1), updatedAt: new Date(2026, 0, 1), ...over
});

const generate = async (
  type: ReportComponentType,
  transactions: Transaction[],
  options: { filters?: CustomReport['filters']; splits?: TransactionSplit[]; budgets?: Budget[] } = {}
): Promise<unknown> => {
  const generated = await customReportService.generateReportData({
    id: 'r', name: 'Synthetic', description: '',
    components: [{ id: 'c', type, title: '', config: {}, width: 'full' }],
    filters: options.filters ?? { dateRange: 'month' },
    createdAt: new Date(2026, 0, 1), updatedAt: new Date(2026, 0, 1)
  }, { transactions, accounts: ACCOUNTS, budgets: options.budgets ?? [], categories: CATEGORIES, transactionSplits: options.splits ?? [] });
  return generated.data.c;
};

beforeEach(() => {
  vi.useRealTimers();
  vi.useFakeTimers();
  vi.setSystemTime(new Date(2026, 6, 20, 12));
});
afterEach(() => { vi.useRealTimers(); });

const SPLIT_SHOP = { ...spend('shop', '2026-07-05', 100, ''), isSplit: true };
const LINES = [split('l1', 'shop', 'groceries', -70, 0), split('l2', 'shop', 'home', -30, 1)];

describe('a split payment', () => {
  it('counts under each of its categories and is one transaction', async () => {
    const pie = await generate('pie-chart', [SPLIT_SHOP], { splits: LINES });
    expect(pie).toEqual({ labels: ['Groceries', 'Home'], data: [70, 30] });
    const stats = await generate('summary-stats', [SPLIT_SHOP], { splits: LINES });
    expect(stats).toMatchObject({ expenses: 100, transactionCount: 1, avgTransaction: 100 });
  });

  it('is listed whole, or as the lines of a category that was asked for', async () => {
    expect(await generate('table', [SPLIT_SHOP], { splits: LINES }))
      .toMatchObject([{ category: 'Split', amount: -100 }]);
    // Food is the group above Groceries.
    expect(await generate('table', [SPLIT_SHOP], { splits: LINES, filters: { dateRange: 'month', categories: ['food'] } }))
      .toMatchObject([{ category: 'Groceries', amount: -70 }]);
  });
});

it('hands the ring every category, largest first, so its slices are the whole spend', async () => {
  const rows = [spend('a', '2026-07-01', 5, 'home'), spend('b', '2026-07-02', 90, 'groceries'), spend('c', '2026-07-03', 20, 'eating-out')];
  expect(await generate('pie-chart', rows))
    .toEqual({ labels: ['Groceries', 'Eating out', 'Home'], data: [90, 20, 5] });
});

it('includes the last day of a chosen range', async () => {
  const filters: CustomReport['filters'] = { dateRange: 'custom', customStartDate: '2026-07-01', customEndDate: '2026-07-05' };
  expect(await generate('summary-stats', [spend('a', '2026-07-05', 10, 'home'), spend('b', '2026-07-06', 99, 'home')], { filters }))
    .toMatchObject({ expenses: 10 });
});

describe('spending beside its budget', () => {
  it('takes in the categories beneath the budget, and gives the rest a row of its own', async () => {
    const rows = [spend('a', '2026-07-01', 80, 'groceries'), spend('b', '2026-07-02', 45, 'eating-out'), spend('c', '2026-07-03', 7, 'home')];
    const breakdown = await generate('category-breakdown', rows, { budgets: [budget({})] }) as CategoryBreakdownRow[];
    expect(breakdown).toEqual([
      { category: 'Food', actual: 125, budget: 100, left: -25 },
      { category: 'Home', actual: 7, budget: null, left: null }
    ]);
  });

  it('leaves out a budget that has stopped or is switched off', async () => {
    const budgets = [budget({ endDate: '2026-06-30' }), budget({ id: 'b2', isActive: false })];
    expect(await generate('category-breakdown', [], { budgets })).toEqual([]);
  });

  it('is its share of the period, or nothing where there is no honest share', () => {
    expect(budgetForRange(budget({ period: 'yearly', amount: 1200 }), 'month')?.toNumber()).toBe(100);
    expect(budgetForRange(budget({}), 'year')?.toNumber()).toBe(1200);
    expect(budgetForRange(budget({ period: 'every', repeatCount: 2, repeatUnit: 'month' }), 'quarter')?.toNumber()).toBe(150);
    expect(budgetForRange(budget({ period: 'weekly' }), 'month')).toBeNull();
    expect(budgetForRange(budget({}), 'custom')).toBeNull();
  });
});

describe('the period before', () => {
  it('is read from the ledger, over the same days', async () => {
    const rows = [spend('now', '2026-07-10', 50, 'home'), spend('then', '2025-07-20', 30, 'home'), spend('later', '2025-07-21', 99, 'home')];
    const comparison = await generate('date-comparison', rows, { filters: { dateRange: 'year' } }) as PeriodComparison;
    expect(comparison.current.expenses).toBe(50);
    expect(comparison.previous.expenses).toBe(30);
  });

  const days = (type: CustomReport['filters']['dateRange'], from: Date, to: Date, now: Date): string => {
    const { previous } = comparisonRanges(type, { startDate: from, endDate: to }, now);
    return `${dayOf(previous.startDate)} ${dayOf(previous.endDate)}`;
  };

  it('is the whole of it once this one has finished', () => {
    expect(days('month', new Date(2026, 2, 1), new Date(2026, 2, 31), new Date(2026, 2, 31))).toBe('2026-02-01 2026-02-28');
    expect(days('month', new Date(2026, 2, 1), new Date(2026, 2, 31), new Date(2026, 2, 30))).toBe('2026-02-01 2026-02-28');
  });

  it('is as many days again for a range chosen by hand', () => {
    expect(days('custom', new Date(2026, 5, 10), new Date(2026, 5, 19), new Date(2026, 6, 20))).toBe('2026-05-31 2026-06-09');
  });
});

describe('a chart over time', () => {
  const filters = (start: string, end: string): CustomReport['filters'] =>
    ({ dateRange: 'custom', customStartDate: start, customEndDate: end });
  const chart = async (rows: Transaction[], wanted?: CustomReport['filters']): Promise<{ labels: string[]; datasets: Array<{ label: string; data: number[] }> }> =>
    await generate('line-chart', rows, { filters: wanted }) as { labels: string[]; datasets: Array<{ label: string; data: number[] }> };
  const ROWS = [spend('a', '2026-07-05', 40, 'home'), spend('b', '2026-07-05', 10, 'home'), spend('c', '2026-07-18', 5, 'home')];

  it('is drawn by day for one month, quiet days included, and stops today', async () => {
    const { labels, datasets } = await chart(ROWS);
    expect(labels).toHaveLength(20);
    expect([labels[0], labels[19]]).toEqual(['1 Jul', '20 Jul']);
    const spending = datasets.find(d => d.label === 'Spending')?.data ?? [];
    expect([spending[4], spending[5], spending[17]]).toEqual([50, 0, 5]);
  });

  it('is drawn by month from the third month, with a quiet month shown as nothing', async () => {
    const { labels, datasets } = await chart(
      [spend('a', '2026-03-05', 40, 'home'), spend('b', '2026-05-05', 10, 'home')], filters('2026-01-01', '2026-06-30')
    );
    expect(labels).toEqual(['Mar 2026', 'Apr 2026', 'May 2026', 'Jun 2026']);
    expect(datasets.find(d => d.label === 'Spending')?.data).toEqual([40, 0, 10, 0]);
  });

  it('has nothing to draw when nothing happened', async () => {
    expect((await chart([])).labels).toEqual([]);
  });
});
