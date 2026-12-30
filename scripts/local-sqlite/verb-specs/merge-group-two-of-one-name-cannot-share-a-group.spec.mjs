import { USER, GROUP_FOOD, GROUP_HOUSEHOLD, HOUSEHOLD_FRUIT_BUDGET, twoGroups, groupPlan, FOOD_FRUIT, FOOD_SNACKS, FOOD_TAKEAWAY, categoryShape, budgetFiledAs, auditShape } from './_shared.mjs';

export default {
  invariant: 'C-12',
  title: 'moving Fruit beside Fruit is refused by name',
  design: 'merge_category_group 20261229180000',
  consequence: 'a unique key fails with a sentence nobody can act on',
  parity: 'match',

  setup: twoGroups,
  command: { verb: 'merge_category_group', payload: { source_id: GROUP_FOOD, target_id: GROUP_HOUSEHOLD, plan: groupPlan({ children: [FOOD_FRUIT, FOOD_SNACKS, FOOD_TAKEAWAY].map(id => ({ id, join_id: null })) }), user_id: USER } },
  expect: { outcome: 'refused', error: 'merge_name_taken' },

  state: [
    categoryShape(GROUP_FOOD, 'Food:expense:sub:0002:-:active'),
    budgetFiledAs(HOUSEHOLD_FRUIT_BUDGET, 'Fruit/Fruit'),
    auditShape('NONE'),
  ],
};
