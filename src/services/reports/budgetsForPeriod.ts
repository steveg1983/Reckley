import type { Budget, Category } from '../../types';
import { buildCategoryChildIndex, collectBudgetCategoryIds } from '../../utils/budgetSpending';
import { toDecimal, type DecimalInstance } from '../../utils/decimal';
import { buildCategoryKindLookup, classifyFlow, type FlowFactorResolver } from '../../utils/incomeExpense';
import type { SplitExpandedTransaction } from '../../utils/transactionSplits';
import { budgetForRange, runsWithin, type ReportRangeType } from './reportPeriods';

export interface BudgetInPeriod {
  budget: Budget;
  /** The budget's own name, or its category's. */
  name: string;
  spent: DecimalInstance;
  /** The budget's share of the period, or null where it has no honest one. */
  allowance: DecimalInstance | null;
}

/**
 * What was spent in a report's period beside each budget's share of it: one
 * reading for the custom reports and the exports. A budget takes in the
 * categories beneath its own, as on the Budget page, and a refund reduces it.
 */
export function budgetsForPeriod(
  rows: readonly SplitExpandedTransaction[],
  categories: Category[],
  budgets: readonly Budget[],
  rangeType: ReportRangeType,
  range: { startDate: Date; endDate: Date },
  convert?: FlowFactorResolver
): { budgeted: BudgetInPeriod[]; unbudgeted: Array<{ categoryId: string; spent: DecimalInstance }> } {
  const kinds = buildCategoryKindLookup(categories);
  const spentIn = new Map<string, DecimalInstance>();
  for (const row of rows) {
    if (classifyFlow(row, kinds) !== 'expense') continue;
    const factor = convert?.(row) ?? null;
    const amount = factor === null ? toDecimal(row.amount) : toDecimal(row.amount).times(factor);
    spentIn.set(row.category, (spentIn.get(row.category) ?? toDecimal(0)).minus(amount));
  }

  const nameOf = (id: string): string => categories.find(c => c.id === id)?.name ?? 'Unknown category';
  const childIndex = buildCategoryChildIndex(categories);
  const covered = new Set<string>();
  const budgeted = budgets
    .filter(budget => budget.isActive && runsWithin(budget, range))
    .map((budget): BudgetInPeriod => {
      let spent = toDecimal(0);
      for (const id of collectBudgetCategoryIds(budget.categoryId, childIndex)) {
        covered.add(id);
        spent = spent.plus(spentIn.get(id) ?? toDecimal(0));
      }
      return { budget, name: budget.name || nameOf(budget.categoryId), spent, allowance: budgetForRange(budget, rangeType) };
    });
  return {
    budgeted,
    unbudgeted: [...spentIn].filter(([id]) => !covered.has(id)).map(([categoryId, spent]) => ({ categoryId, spent })),
  };
}
