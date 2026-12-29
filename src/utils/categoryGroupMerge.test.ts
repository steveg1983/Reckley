import { describe, expect, it } from 'vitest';
import type { Budget, Category } from '../types';
import {
  KEEP_EVERY_BUDGET, budgetClashes, childRows, groupTargets, isAnswered, planFrom, suggestedChoices, unsettledRows
} from './categoryGroupMerge';

const group = (id: string, name: string, over: Partial<Category> = {}): Category =>
  ({ id, name, type: 'expense', level: 'sub', parentId: 'type-expense', ...over });
const inside = (id: string, name: string, parentId: string, over: Partial<Category> = {}): Category =>
  ({ id, name, type: 'expense', level: 'detail', parentId, ...over });
const budget = (id: string, categoryId: string): Budget => ({
  id, categoryId, amount: 10, period: 'monthly', isActive: true, spent: 0,
  createdAt: new Date('2026-01-01'), updatedAt: new Date('2026-01-01')
});

const food = group('food', 'Food');
const CATEGORIES: Category[] = [
  food,
  group('house', 'Household'),
  group('pay', 'Pay', { type: 'income' }),
  group('gone', 'Hidden', { isActive: false }),
  group('adjust', 'Adjustments', { type: 'both', isSystem: true }),
  inside('f-fruit', 'fruit ', 'food'),
  inside('f-snacks', 'Snacks', 'food'),
  inside('f-bucket', 'Unassigned', 'food', { isUnassignedBucket: true }),
  inside('h-fruit', 'Fruit', 'house'),
  inside('h-hidden', 'Snacks', 'house', { isActive: false })
];

describe('laying out a category group merge', () => {
  it('offers only groups that run the same way and are in use', () => {
    expect(groupTargets(CATEGORIES, food).map(c => c.id)).toEqual(['house']);
  });

  it('joins what has the same name, whatever its capitals and spaces, and moves the rest', () => {
    expect(suggestedChoices(childRows(CATEGORIES, 'food', 'house')))
      .toEqual({ 'f-fruit': 'h-fruit', 'f-snacks': null, 'f-bucket': null });
  });

  it('never offers to join a bucket of uncategorised rows, or into a hidden category', () => {
    const rows = childRows(CATEGORIES, 'food', 'house');
    expect(rows.find(r => r.category.id === 'f-bucket')?.joinable).toEqual([]);
    expect(rows.find(r => r.category.id === 'f-snacks')?.joinable.map(c => c.id)).toEqual(['h-fruit']);
  });

  it('asks for an answer where the name is taken and nothing is chosen', () => {
    const rows = childRows(CATEGORIES, 'food', 'house');
    expect(unsettledRows(rows, suggestedChoices(rows)).map(r => r.category.id)).toEqual(['f-snacks']);
    expect(unsettledRows(rows, { 'f-snacks': 'h-fruit' })).toEqual([]);
  });

  it('finds every category that would be left with two budgets, the groups themselves included', () => {
    const budgets = [budget('b1', 'f-fruit'), budget('b2', 'h-fruit'), budget('b3', 'food'), budget('b4', 'house'), budget('b5', 'f-snacks')];
    const clashes = budgetClashes(CATEGORIES, budgets, 'food', 'house', { 'f-fruit': 'h-fruit', 'f-snacks': null });
    expect(clashes.map(c => [c.categoryId, c.budgets.map(b => b.budget.id)]))
      .toEqual([['house', ['b3', 'b4']], ['h-fruit', ['b1', 'b2']]]);
  });

  it('says nothing about two budgets that were already side by side', () => {
    expect(budgetClashes(CATEGORIES, [budget('b1', 'h-fruit'), budget('b2', 'h-fruit')], 'food', 'house', {})).toEqual([]);
  });

  it('two categories joining the same one count as a clash even when that one has no budget', () => {
    const clashes = budgetClashes(CATEGORIES, [budget('b1', 'f-fruit'), budget('b2', 'f-snacks')], 'food', 'house',
      { 'f-fruit': 'h-fruit', 'f-snacks': 'h-fruit' });
    expect(clashes[0]?.budgets.map(b => b.budget.id)).toEqual(['b1', 'b2']);
  });

  it('drops only the budgets not chosen, and none when all are kept', () => {
    const rows = childRows(CATEGORIES, 'food', 'house');
    const choices = { 'f-fruit': 'h-fruit', 'f-snacks': 'h-fruit', 'f-bucket': null };
    const clashes = budgetClashes(CATEGORIES, [budget('b1', 'f-fruit'), budget('b2', 'h-fruit')], 'food', 'house', choices);
    const [clash] = clashes;
    expect(clash && isAnswered(clash, {})).toBe(false);
    expect(clash && isAnswered(clash, { 'h-fruit': 'a-budget-from-another-pairing' })).toBe(false);
    expect(planFrom(rows, choices, clashes, { 'h-fruit': 'b1' }).dropBudgetIds).toEqual(['b2']);
    expect(planFrom(rows, choices, clashes, { 'h-fruit': KEEP_EVERY_BUDGET }).dropBudgetIds).toEqual([]);
  });
});
