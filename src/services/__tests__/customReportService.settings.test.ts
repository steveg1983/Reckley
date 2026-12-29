/** Every setting the builder offers changes the report. Figures are invented. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { customReportService } from '../customReportService';
import type { Budget, Category, ReportComponentConfig, ReportComponentType, Transaction } from '../../types';

const CATEGORIES: Category[] = [
  { id: 'pay', name: 'Pay', type: 'income', level: 'detail' },
  { id: 'food', name: 'Food', type: 'expense', level: 'detail' }
];

const row = (id: string, day: string, amount: number): Transaction => ({
  id, date: new Date(`${day}T00:00:00.000Z`), amount, description: id, category: amount > 0 ? 'pay' : 'food',
  accountId: 'acc', type: amount > 0 ? 'income' : 'expense', cleared: false
});

const ROWS = [row('Bread', '2026-07-02', -5), row('Wages', '2026-07-10', 60), row('Feast', '2026-07-05', -90)];
const BUDGET: Budget = {
  id: 'b', categoryId: 'food', amount: 100, period: 'monthly', isActive: true, spent: 0,
  createdAt: new Date(2026, 0, 1), updatedAt: new Date(2026, 0, 1)
};

const generate = async (type: ReportComponentType, config: ReportComponentConfig): Promise<unknown> => {
  const generated = await customReportService.generateReportData({
    id: 'r', name: 'Synthetic', description: '',
    components: [{ id: 'c', type, title: '', config, width: 'full' }],
    filters: { dateRange: 'month' }, createdAt: new Date(2026, 0, 1), updatedAt: new Date(2026, 0, 1)
  }, { transactions: ROWS, accounts: [], budgets: [BUDGET], categories: CATEGORIES, transactionSplits: [] });
  return generated.data.c;
};

const listed = async (config: ReportComponentConfig): Promise<string[]> => {
  const rows = await generate('table', config);
  return Array.isArray(rows) ? rows.map((r: { description: string }) => r.description) : [];
};

/** Each line's name and what its days come to. */
const drawn = (chart: unknown): Array<[string, number]> =>
  (chart as { datasets: Array<{ label: string; data: number[] }> }).datasets
    .map(({ label, data }) => [label, data.reduce((sum, value) => sum + value, 0)]);

beforeEach(() => {
  vi.useRealTimers();
  vi.useFakeTimers();
  vi.setSystemTime(new Date(2026, 6, 20, 12));
});
afterEach(() => { vi.useRealTimers(); });

describe('the settings of a custom report', () => {
  it('shows the figures ticked, and all of them when none were ever chosen', async () => {
    expect(await generate('summary-stats', { metrics: ['netIncome', 'income'] })).toEqual({ income: 60, netIncome: -35 });
    expect(await generate('summary-stats', { metrics: [] })).toEqual({});
    expect(Object.keys(Object(await generate('summary-stats', {})))).toHaveLength(6);
  });

  it.each(['line-chart', 'bar-chart'] as const)('draws what was chosen on a %s', async type => {
    expect(drawn(await generate(type, { dataType: 'income-vs-expenses' }))).toEqual([['Income', 60], ['Spending', 95]]);
    expect(drawn(await generate(type, { dataType: 'income' }))).toEqual([['Income', 60]]);
    expect(drawn(await generate(type, { dataType: 'expenses' }))).toEqual([['Spending', 95]]);
    expect(drawn(await generate(type, { dataType: 'net' }))).toEqual([['Income less spending', -35]]);
  });

  it('draws a chart saved under an old name as it always was', async () => {
    expect(drawn(await generate('line-chart', { dataType: 'both', showLegend: true }))).toEqual([['Income', 60], ['Spending', 95]]);
    expect(drawn(await generate('bar-chart', { dataType: 'monthly-expenses', orientation: 'vertical' }))).toEqual([['Spending', 95]]);
  });

  it('lists transactions in the order chosen, by size and not by sign', async () => {
    expect(await listed({ sortBy: 'amount', sortOrder: 'desc' })).toEqual(['Feast', 'Wages', 'Bread']);
    expect(await listed({ sortBy: 'amount', sortOrder: 'asc' })).toEqual(['Bread', 'Wages', 'Feast']);
    expect(await listed({ sortBy: 'date', sortOrder: 'desc' })).toEqual(['Wages', 'Feast', 'Bread']);
    expect(await listed({ sortBy: 'date', sortOrder: 'asc' })).toEqual(['Bread', 'Feast', 'Wages']);
    expect(await listed({ sortBy: 'description', sortOrder: 'asc' })).toEqual(['Bread', 'Feast', 'Wages']);
  });

  it('lists as many as were asked for', async () => {
    expect(await listed({ sortBy: 'date', sortOrder: 'asc', limit: 1 })).toEqual(['Bread']);
  });

  it('leaves budgets out when they were not wanted', async () => {
    expect(await generate('category-breakdown', { comparisonType: 'budget' })).toMatchObject([{ actual: 95, budget: 100, left: 5 }]);
    expect(await generate('category-breakdown', { comparisonType: 'none' })).toMatchObject([{ actual: 95, budget: null, left: null }]);
  });
});
