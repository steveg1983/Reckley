import { USER, GROUP_FOOD, GROUP_HOUSEHOLD, HOUSEHOLD_FRUIT_BUDGET, twoGroups, groupPlan, FOOD_SNACKS, categoryShape, budgetFiledAs, auditShape } from './_shared.mjs';

export default {
  invariant: 'C-12',
  title: 'a group joins a group',
  design: 'merge_category_group 20261229180000',
  consequence: 'a group is emptied into one category by a call that skipped the leaf rules',
  parity: 'match',

  setup: twoGroups,
  command: { verb: 'merge_category_group', payload: { source_id: GROUP_FOOD, target_id: FOOD_SNACKS, plan: groupPlan(), user_id: USER } },
  expect: { outcome: 'refused', error: 'merge_target_is_not_group' },

  state: [
    categoryShape(GROUP_FOOD, 'Food:expense:sub:0002:-:active'),
    budgetFiledAs(HOUSEHOLD_FRUIT_BUDGET, 'Fruit/Fruit'),
    auditShape('NONE'),
  ],
};
