import type { CategoryGroupMergePlan, CategoryGroupMergeResult } from '../types';

/**
 * A group merge as both database engines spell it: `merge_category_group` is
 * one name and one payload in Postgres and in the ledger file.
 */
export const groupPlanToWire = (plan: CategoryGroupMergePlan): Record<string, unknown> => ({
  children: plan.children.map(child => ({ id: child.id, join_id: child.joinId })),
  drop_budget_ids: plan.dropBudgetIds
});

/** The store's own counts. A count that is missing or unreadable is an error, never a zero. */
export const groupResultFromWire = (
  sourceId: string,
  targetId: string,
  row: Record<string, unknown>
): CategoryGroupMergeResult => {
  const counted = (key: string): number => {
    const value = Number(row[key]);
    if (row[key] == null || !Number.isInteger(value)) {
      throw new Error(`merge_category_group answered without a count of ${key}`);
    }
    return value;
  };
  return {
    sourceId,
    targetId,
    transactions: counted('transactions'),
    splitLines: counted('split_lines'),
    splitTransactions: counted('split_transactions'),
    budgets: counted('budgets'),
    recurring: counted('recurring'),
    expectedItems: counted('expected_items'),
    forecastFigures: counted('forecast_adjustments'),
    categoriesJoined: counted('categories_joined'),
    categoriesMoved: counted('categories_moved'),
    budgetsDropped: counted('budgets_dropped')
  };
};
