import { USER, CORNER_SHOP, EVERYDAY, GROUP_FOOD, GROUP_HOUSEHOLD, FOOD_FRUIT, FOOD_SNACKS, FOOD_TAKEAWAY,
  FOOD_FRUIT_BUDGET, HOUSEHOLD_FRUIT_BUDGET, twoGroups, groupPlan, categoryShape, filedAs, budgetFiledAs, budgetShape,
  auditShape, balanceIdentityHolds } from './_shared.mjs';

export default {
  invariant: 'U-1',
  title: 'two categories join, one moves across, the unwanted budget goes, and the group is removed',
  design: 'merge_category_group 20261229180000',
  consequence: 'a half-merged group, with some history under each and no record of which',
  parity: 'match',

  setup: twoGroups,
  command: { verb: 'merge_category_group', payload: { source_id: GROUP_FOOD, target_id: GROUP_HOUSEHOLD, plan: groupPlan(), user_id: USER } },
  expect: { outcome: 'ok' },

  result: { categories_joined: 2, categories_moved: 1, budgets_dropped: 1, budgets: 1, transactions: 1 },

  state: [
    categoryShape(GROUP_FOOD, 'GONE'),
    categoryShape(FOOD_FRUIT, 'GONE'),
    categoryShape(FOOD_TAKEAWAY, 'GONE'),
    categoryShape(FOOD_SNACKS, 'Snacks:expense:detail:00b2:-:active'),
    filedAs(CORNER_SHOP, 'Household/Household'),
    budgetFiledAs(FOOD_FRUIT_BUDGET, 'Fruit/Fruit'),
    budgetShape(HOUSEHOLD_FRUIT_BUDGET, 'GONE'),
    auditShape('budget/delete,budget/update,category/delete,category/delete,category/delete,category/update,transaction/update'),
    balanceIdentityHolds(EVERYDAY),
  ],
};
