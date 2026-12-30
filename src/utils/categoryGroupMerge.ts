import type { Budget, Category, CategoryGroupMergePlan } from '../types';
import { compareNames } from './localeFormat';

/**
 * Laying out a category group merge before anything happens: what is paired
 * with what, what the person may choose instead, and which budgets would end up
 * side by side. The stores judge the plan again (merge_category_group).
 */

/** Where one category inside the group goes: joins `joinId`, or moves across as it is. */
export type ChildChoices = Readonly<Record<string, string | null>>;

/** 'all', or the id of the one budget to keep. Absent: not answered yet. */
export type BudgetChoices = Readonly<Record<string, string>>;

export const KEEP_EVERY_BUDGET = 'all';

export interface ChildRow {
  category: Category;
  /** The categories in the other group it may join. */
  joinable: Category[];
  /** The other group already has one of this exact name, so it cannot move across beside it. */
  nameTaken: boolean;
}

/** One category that would be left measured by more than one budget. */
export interface BudgetClash {
  /** The category that stays. */
  categoryId: string;
  categoryName: string;
  budgets: Array<{ budget: Budget; from: string }>;
}

const sameName = (a: string, b: string): boolean => a.trim().toLowerCase() === b.trim().toLowerCase();

const insideOf = (categories: readonly Category[], groupId: string): Category[] =>
  categories.filter(c => c.parentId === groupId).sort((a, b) => compareNames(a.name, b.name));

const directionFits = (source: Category, target: Category): boolean =>
  target.type === 'both' || target.type === source.type;

const isBuiltIn = (c: Category): boolean =>
  c.isSystem === true || c.isTransferCategory === true || c.isRevaluationCategory === true || c.isUnassignedBucket === true;

/** Why this group cannot be merged away, or null when it can. */
export const groupMergeBlockedReason = (group: Category): string | null =>
  isBuiltIn(group) ? 'The app uses this built-in group, so it cannot be merged away.' : null;

/** The groups this one may join. */
export const groupTargets = (categories: readonly Category[], source: Category): Category[] =>
  categories
    .filter(c => c.level === 'sub' && c.id !== source.id && c.parentId !== source.id && c.isActive !== false
      && !isBuiltIn(c) && directionFits(source, c))
    .sort((a, b) => compareNames(a.name, b.name));

/** Every category inside the group, with what may become of it. */
export const childRows = (categories: readonly Category[], sourceId: string, targetId: string): ChildRow[] => {
  const hasInside = new Set(categories.map(c => c.parentId));
  const there = insideOf(categories, targetId);
  return insideOf(categories, sourceId).map(category => ({
    category,
    joinable: isBuiltIn(category) || hasInside.has(category.id)
      ? []
      : there.filter(c => c.isActive !== false && c.isTransferCategory !== true && c.isUnassignedBucket !== true
        && !hasInside.has(c.id) && directionFits(category, c)),
    nameTaken: there.some(c => c.name === category.name)
  }));
};

/** Same name, joined; everything else moves across. */
export const suggestedChoices = (rows: readonly ChildRow[]): ChildChoices =>
  Object.fromEntries(rows.map(row => [
    row.category.id,
    (row.joinable.find(c => c.name === row.category.name)
      ?? row.joinable.find(c => sameName(c.name, row.category.name)))?.id ?? null
  ]));

/** The rows that still need the person to pick something for them to join. */
export const unsettledRows = (rows: readonly ChildRow[], choices: ChildChoices): ChildRow[] =>
  rows.filter(row => row.nameTaken && (choices[row.category.id] ?? null) === null);

/**
 * Where a merge would leave one category with more than one budget. The groups
 * themselves are a pair like any other: a budget can sit on a group.
 */
export const budgetClashes = (
  categories: readonly Category[],
  budgets: readonly Budget[],
  sourceId: string,
  targetId: string,
  choices: ChildChoices
): BudgetClash[] => {
  const joined = new Map<string, string>([[sourceId, targetId]]);
  for (const [id, joinId] of Object.entries(choices)) {
    if (joinId !== null) joined.set(id, joinId);
  }
  const nameOf = (id: string): string => categories.find(c => c.id === id)?.name ?? '';
  return [...new Set(joined.values())].flatMap(stays => {
    const here = budgets.filter(b => b.categoryId === stays || joined.get(b.categoryId) === stays);
    const arriving = here.some(b => b.categoryId !== stays);
    return arriving && here.length > 1
      ? [{ categoryId: stays, categoryName: nameOf(stays), budgets: here.map(budget => ({ budget, from: nameOf(budget.categoryId) })) }]
      : [];
  });
};

/** The answer still stands: it names every budget, or one of these. */
export const isAnswered = (clash: BudgetClash, choices: BudgetChoices): boolean => {
  const choice = choices[clash.categoryId];
  return choice === KEEP_EVERY_BUDGET || clash.budgets.some(({ budget }) => budget.id === choice);
};

export const planFrom = (
  rows: readonly ChildRow[],
  choices: ChildChoices,
  clashes: readonly BudgetClash[],
  kept: BudgetChoices
): CategoryGroupMergePlan => ({
  children: rows.map(row => ({ id: row.category.id, joinId: choices[row.category.id] ?? null })),
  dropBudgetIds: clashes.flatMap(clash => (kept[clash.categoryId] === KEEP_EVERY_BUDGET
    ? []
    : clash.budgets.map(({ budget }) => budget.id).filter(id => id !== kept[clash.categoryId])))
});
