/**
 * What each block of a custom report lets a person choose, in one place: the
 * builder draws these, the generator obeys them and the viewer words them.
 *
 * Until 28 December 2026 the builder drew a box for whatever happened to be in a
 * block's stored settings. Most of those boxes were read by nothing, and the
 * rest had to be typed in code (`netIncome`, `desc`). A setting goes here only
 * with the code that obeys it. Reports saved before then may still carry the
 * dead ones; they are kept as they are and ignored.
 */
import type { ReportComponentConfig, Transaction } from '../../types';
import { compareText } from '../../utils/localeFormat';
import { dayOf } from '../../utils/dayKey';

export const SUMMARY_FIGURES = [
  { key: 'income', label: 'Income' },
  { key: 'expenses', label: 'Spending' },
  { key: 'netIncome', label: 'Income less spending' },
  { key: 'savingsRate', label: 'Savings rate' },
  { key: 'transactionCount', label: 'Transactions' },
  { key: 'avgTransaction', label: 'Average payment' }
] as const;

export type SummaryFigure = (typeof SUMMARY_FIGURES)[number]['key'];

/** The figures a summary shows, in the order above. None stated means all. */
export function summaryFigures(config: ReportComponentConfig): SummaryFigure[] {
  const { metrics } = config;
  const all = SUMMARY_FIGURES.map(figure => figure.key);
  return Array.isArray(metrics) ? all.filter(key => metrics.includes(key)) : all;
}

export const CHART_SERIES = [
  { value: 'income-vs-expenses', label: 'Income and spending' },
  { value: 'income', label: 'Income' },
  { value: 'expenses', label: 'Spending' },
  { value: 'net', label: 'Income less spending' }
] as const;

export type ChartSeriesChoice = (typeof CHART_SERIES)[number]['value'];

/** What a line or bar chart draws. A bar chart has always been spending alone. */
export function chartSeries(type: 'line-chart' | 'bar-chart', config: ReportComponentConfig): ChartSeriesChoice {
  return CHART_SERIES.find(option => option.value === config.dataType)?.value
    ?? (type === 'bar-chart' ? 'expenses' : 'income-vs-expenses');
}

type Listed = Pick<Transaction, 'date' | 'amount' | 'description'>;
const newestFirst = (a: Listed, b: Listed): number => compareText(dayOf(b.date), dayOf(a.date));
const size = (row: Listed): number => Math.abs(row.amount);

/** By size, whichever way the money went: spending is stored below zero. */
export const TABLE_ORDERS = [
  { sortBy: 'amount', sortOrder: 'desc', label: 'Largest first', compare: (a: Listed, b: Listed) => size(b) - size(a) },
  { sortBy: 'amount', sortOrder: 'asc', label: 'Smallest first', compare: (a: Listed, b: Listed) => size(a) - size(b) },
  { sortBy: 'date', sortOrder: 'desc', label: 'Newest first', compare: newestFirst },
  { sortBy: 'date', sortOrder: 'asc', label: 'Oldest first', compare: (a: Listed, b: Listed) => newestFirst(b, a) },
  { sortBy: 'description', sortOrder: 'asc', label: 'Description, A to Z', compare: (a: Listed, b: Listed) => compareText(a.description, b.description) }
] as const;

export type TableOrder = (typeof TABLE_ORDERS)[number];

export function tableOrder(config: ReportComponentConfig): TableOrder {
  return TABLE_ORDERS.find(order => order.sortBy === config.sortBy && order.sortOrder === config.sortOrder)
    ?? TABLE_ORDERS.find(order => order.sortBy === config.sortBy)
    ?? TABLE_ORDERS[2];
}

export const TABLE_ROWS_DEFAULT = 20;

/** How many rows a list may show, or null for something that is not a number of rows. */
export function rowLimit(value: unknown): number | null {
  const rows = typeof value === 'string' && value.trim() !== '' ? Number(value) : value;
  return typeof rows === 'number' && Number.isInteger(rows) && rows >= 1 ? rows : null;
}

export const showsShares = (config: ReportComponentConfig): boolean => config.showPercentages === true;
export const setsBesideBudgets = (config: ReportComponentConfig): boolean => config.comparisonType !== 'none';
