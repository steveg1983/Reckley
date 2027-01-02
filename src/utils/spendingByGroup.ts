import type { Category } from '../types';
import type { SplitExpandedTransaction } from './transactionSplits';
import type { FlowFactorResolver } from './incomeExpense';
import { groupCategoryOf } from './monthlyCategoryMatrix';
import { toDecimal, type DecimalInstance } from './decimal';
import { compareNames } from './localeFormat';

/**
 * "Spending by category" under the headings of the person's own category tree,
 * grouped by the rule "Monthly income and expenses" uses, so a group's figure
 * is the same on both.
 *
 * Nothing is left out: a category whose refunds cancelled or outweighed its
 * spending is listed at what it came to, so the rows add up to the period's
 * spending.
 */
export interface SpendingLine {
  categoryId: string;
  name: string;
  /** Spending as a positive figure, refunds taken off. */
  total: number;
  count: number;
  /** Of the whole period's spending, 0 to 100. Null when that comes to nothing. */
  share: number | null;
}

export interface SpendingGroup extends SpendingLine {
  lines: SpendingLine[];
}

export const SPENDING_SORTS = [
  'name-asc', 'name-desc', 'count-asc', 'count-desc', 'share-asc', 'share-desc', 'total-asc', 'total-desc',
] as const;
export type SpendingSort = (typeof SPENDING_SORTS)[number];

interface Running {
  category: Category;
  total: DecimalInstance;
  count: number;
}

/** @param rows already-classified spending (`flows.expenseRows`). */
export function buildSpendingGroups(
  rows: readonly SplitExpandedTransaction[],
  categories: readonly Category[],
  convert?: FlowFactorResolver
): SpendingGroup[] {
  const byId = new Map(categories.map(category => [category.id, category]));
  const running = new Map<string, Running>();
  let spent = toDecimal(0);

  for (const row of rows) {
    const category = byId.get(row.category);
    if (!category) continue;
    const factor = convert?.(row) ?? null;
    const amount = factor !== null ? toDecimal(row.amount).times(factor) : toDecimal(row.amount);
    const line = running.get(category.id) ?? { category, total: toDecimal(0), count: 0 };
    line.total = line.total.minus(amount);
    line.count += 1;
    running.set(category.id, line);
    spent = spent.minus(amount);
  }

  const finished = ({ category, total, count }: Running): SpendingLine => ({
    categoryId: category.id,
    name: category.name,
    total: total.toNumber(),
    count,
    share: spent.greaterThan(0) ? total.dividedBy(spent).times(100).toNumber() : null,
  });

  const groups = new Map<string, Running & { lines: SpendingLine[] }>();
  for (const line of running.values()) {
    const heading = groupCategoryOf(line.category, byId);
    const group = groups.get(heading.id) ?? { category: heading, total: toDecimal(0), count: 0, lines: [] };
    group.total = group.total.plus(line.total);
    group.count += line.count;
    group.lines.push(finished(line));
    groups.set(heading.id, group);
  }

  return [...groups.values()].map(group => ({ ...finished(group), lines: group.lines }));
}

function compareLines(a: SpendingLine, b: SpendingLine, sort: SpendingSort): number {
  const byName = compareNames(a.name, b.name);
  switch (sort) {
    case 'name-asc': return byName;
    case 'name-desc': return -byName;
    case 'count-asc': return a.count - b.count || byName;
    case 'count-desc': return b.count - a.count || byName;
    // A share is the total over one figure, so the two orders are the same.
    case 'share-asc':
    case 'total-asc': return a.total - b.total || byName;
    case 'share-desc':
    case 'total-desc': return b.total - a.total || byName;
  }
}

/** The groups in order, and the categories in the same order inside each. */
export function sortSpendingGroups(groups: readonly SpendingGroup[], sort: SpendingSort): SpendingGroup[] {
  return groups
    .map(group => ({ ...group, lines: [...group.lines].sort((a, b) => compareLines(a, b, sort)) }))
    .sort((a, b) => compareLines(a, b, sort));
}
