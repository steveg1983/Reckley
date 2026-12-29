import type {
  Budget,
  Category,
  CategoryGroupMergePlan,
  CategoryGroupMergeResult,
  CategoryMergeResult,
  Transaction,
  TransactionSplit
} from '../../types';

/**
 * Merging categories in browser storage: `merge_categories` and
 * `merge_category_group` (20261229180000) written out over plain collections.
 *
 * Pure on purpose. A merge is worked out whole before anything is written, so a
 * refusal, in the last pair of a group's plan as much as the first, leaves
 * browser storage exactly as it was.
 *
 * Forecast figures are not here: this store keeps none. Nor are recurring
 * templates, which nothing writes to it.
 */

/** Everything in browser storage that names a category. */
export interface CategoryShelf {
  categories: Category[];
  transactions: Transaction[];
  splits: TransactionSplit[];
  budgets: Budget[];
  /** Table-shaped rows, as this store keeps them. */
  expectedItems: Record<string, unknown>[];
}

type Counts = Omit<CategoryMergeResult, 'sourceId' | 'targetId'>;

const NOTHING: Counts = {
  transactions: 0, splitLines: 0, splitTransactions: 0, budgets: 0, recurring: 0, expectedItems: 0, forecastFigures: 0
};

const add = (a: Counts, b: Counts): Counts => ({
  transactions: a.transactions + b.transactions,
  splitLines: a.splitLines + b.splitLines,
  splitTransactions: a.splitTransactions + b.splitTransactions,
  budgets: a.budgets + b.budgets,
  recurring: a.recurring + b.recurring,
  expectedItems: a.expectedItems + b.expectedItems,
  forecastFigures: a.forecastFigures + b.forecastFigures
});

/** Move every reference and remove the source. Judges nothing; its callers do. */
const absorb = (shelf: CategoryShelf, sourceId: string, targetId: string, now: Date): { shelf: CategoryShelf; counts: Counts } => {
  // Split lines keep their amounts and memos: two lines of one transaction
  // landing on the same category stay two lines, because adding them together
  // would destroy the person's own breakdown.
  const lines = shelf.splits.filter(line => line.category === sourceId);
  const counts: Counts = {
    ...NOTHING,
    transactions: shelf.transactions.filter(t => t.category === sourceId).length,
    splitLines: lines.length,
    splitTransactions: new Set(lines.map(line => line.transactionId)).size,
    budgets: shelf.budgets.filter(b => b.categoryId === sourceId).length,
    expectedItems: shelf.expectedItems.filter(item => item.category_id === sourceId).length
  };
  return {
    counts,
    shelf: {
      categories: shelf.categories.filter(c => c.id !== sourceId),
      transactions: shelf.transactions.map(t => (t.category === sourceId ? { ...t, category: targetId } : t)),
      splits: shelf.splits.map(line => (line.category === sourceId ? { ...line, category: targetId } : line)),
      budgets: shelf.budgets.map(b => (b.categoryId === sourceId ? { ...b, categoryId: targetId, updatedAt: now } : b)),
      expectedItems: shelf.expectedItems.map(item =>
        item.category_id === sourceId ? { ...item, category_id: targetId, updated_at: now.toISOString() } : item)
    }
  };
};

/** One category joined to another, with the database's refusals in its order. */
export const mergeStoredCategories = (
  shelf: CategoryShelf,
  sourceId: string,
  targetId: string,
  now: Date
): { shelf: CategoryShelf; counts: Counts } => {
  if (!sourceId || !targetId) {
    throw new Error('A merge needs the category to merge away and the category to merge it into');
  }
  if (sourceId === targetId) {
    throw new Error('A category cannot be merged into itself');
  }
  const { categories } = shelf;
  const source = categories.find(c => c.id === sourceId);
  const target = categories.find(c => c.id === targetId);
  if (!source || !target) {
    throw new Error('Category not found');
  }

  if (source.level === 'type') {
    throw new Error(`"${source.name}" is a top-level heading, not a category things are filed under`);
  }
  if (source.isTransferCategory === true) {
    throw new Error('Transfer categories are managed automatically from their account — close the account instead');
  }
  if (source.isRevaluationCategory === true || source.isSystem === true) {
    throw new Error(`"${source.name}" is a built-in category the app files transactions under automatically, so it cannot be merged away`);
  }
  if (source.isUnassignedBucket === true) {
    throw new Error(`Rows in "${source.name}" are not categorised at all — file them from the review band rather than merging the whole bucket into a real category`);
  }
  if (categories.some(c => c.parentId === sourceId)) {
    throw new Error(`"${source.name}" has categories inside it. Merge it into another group, or merge the categories inside it one at a time`);
  }

  if (target.level === 'type') {
    throw new Error(`"${target.name}" is a top-level heading — nothing is filed against one`);
  }
  if (target.isTransferCategory === true) {
    throw new Error(`"${target.name}" belongs to an account's transfer bookkeeping — filing ordinary transactions there would invent transfers that never happened`);
  }
  if (target.isUnassignedBucket === true) {
    throw new Error(`"${target.name}" means "not categorised" — merging into it would un-file transactions that are already filed`);
  }
  if (target.isActive === false) {
    throw new Error(`"${target.name}" is hidden, so nothing can be filed under it — pick a category that is in use`);
  }
  if (categories.some(c => c.parentId === targetId)) {
    throw new Error(`"${target.name}" is a group, and transactions belong to a category inside it — pick one of its detail categories`);
  }
  // A 'both' target takes either, because it carries no direction of its own;
  // nothing else crosses.
  if (target.type !== 'both' && target.type !== source.type) {
    throw new Error(
      `"${source.name}" is an ${source.type} category and "${target.name}" is an ${target.type} one — merging across the two would file money on the wrong side of every report`
    );
  }
  return absorb(shelf, sourceId, targetId, now);
};

const outOfDate = (what: string): Error =>
  new Error(`${what} changed since this merge was laid out. Close it and look again`);

const isInside = (categories: readonly Category[], id: string, groupId: string): boolean => {
  const seen = new Set<string>();
  let parent = categories.find(c => c.id === id)?.parentId ?? undefined;
  while (parent && !seen.has(parent)) {
    if (parent === groupId) return true;
    seen.add(parent);
    const next: string = parent;
    parent = categories.find(c => c.id === next)?.parentId ?? undefined;
  }
  return false;
};

/** One group joined to another from a plan, or a refusal and nothing changed. */
export const mergeStoredCategoryGroup = (
  shelf: CategoryShelf,
  sourceId: string,
  targetId: string,
  plan: CategoryGroupMergePlan,
  now: Date
): { shelf: CategoryShelf; result: CategoryGroupMergeResult } => {
  if (!sourceId || !targetId) {
    throw new Error('A merge needs the group to merge away and the group to merge it into');
  }
  if (sourceId === targetId) {
    throw new Error('A group cannot be merged into itself');
  }
  const { categories } = shelf;
  const source = categories.find(c => c.id === sourceId);
  const target = categories.find(c => c.id === targetId);
  if (!source || !target) {
    throw new Error('Category not found');
  }
  if (source.level !== 'sub') throw new Error(`"${source.name}" is not a group`);
  if (target.level !== 'sub') throw new Error(`"${target.name}" is not a group`);
  if (source.isSystem === true || source.isTransferCategory === true
    || source.isRevaluationCategory === true || source.isUnassignedBucket === true) {
    throw new Error(`"${source.name}" is a built-in group the app uses, so it cannot be merged away`);
  }
  if (target.isSystem === true || target.isTransferCategory === true
    || target.isRevaluationCategory === true || target.isUnassignedBucket === true) {
    throw new Error(`"${target.name}" is a built-in group the app uses, so nothing can be merged into it`);
  }
  if (target.isActive === false) {
    throw new Error(`"${target.name}" is hidden, so nothing can be filed under it. Pick a group that is in use`);
  }
  if (target.type !== 'both' && target.type !== source.type) {
    throw new Error(
      `"${source.name}" is an ${source.type} group and "${target.name}" is an ${target.type} one. Merging across the two would file money on the wrong side of every report`
    );
  }
  if (isInside(categories, targetId, sourceId)) {
    throw new Error(`"${target.name}" is inside "${source.name}", so the one cannot be merged into the other`);
  }

  const inside = categories.filter(c => c.parentId === sourceId);
  const there = categories.filter(c => c.parentId === targetId);
  const planned = new Set(plan.children.map(child => child.id));
  if (planned.size !== plan.children.length || planned.size !== inside.length || inside.some(c => !planned.has(c.id))) {
    throw outOfDate(`The categories in "${source.name}" have`);
  }
  if (plan.children.some(child => child.joinId !== null && !there.some(c => c.id === child.joinId))) {
    throw outOfDate(`The categories in "${target.name}" have`);
  }
  const about = new Set([sourceId, targetId, ...inside.map(c => c.id), ...there.map(c => c.id)]);
  const dropped = new Set(plan.dropBudgetIds);
  for (const id of dropped) {
    const budget = shelf.budgets.find(b => b.id === id);
    if (!budget || !about.has(budget.categoryId)) throw outOfDate('A budget has');
  }
  for (const child of plan.children) {
    const name = inside.find(c => c.id === child.id)?.name;
    if (child.joinId === null && there.some(c => c.name === name)) {
      throw new Error(`"${target.name}" already has a category called "${name}". Join the two instead of moving it across`);
    }
  }

  let next: CategoryShelf = { ...shelf, budgets: shelf.budgets.filter(b => !dropped.has(b.id)) };
  let counts = NOTHING;
  let joined = 0;
  for (const child of plan.children) {
    if (child.joinId === null) {
      next = { ...next, categories: next.categories.map(c => (c.id === child.id ? { ...c, parentId: targetId } : c)) };
      continue;
    }
    const step = mergeStoredCategories(next, child.id, child.joinId, now);
    next = step.shelf;
    counts = add(counts, step.counts);
    joined += 1;
  }
  const last = absorb(next, sourceId, targetId, now);
  return {
    shelf: last.shelf,
    result: {
      sourceId,
      targetId,
      ...add(counts, last.counts),
      categoriesJoined: joined,
      categoriesMoved: plan.children.length - joined,
      budgetsDropped: dropped.size
    }
  };
};
