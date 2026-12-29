import { USER, GROUP_FOOD, GROUP_HOUSEHOLD, HOUSEHOLD_FRUIT_BUDGET, twoGroups, groupPlan, categoryShape, budgetFiledAs, auditShape } from './_shared.mjs';

export default {
  invariant: 'C-12',
  title: 'a category added since the plan was drawn refuses the whole merge',
  design: 'merge_category_group 20261229180000',
  consequence: 'a category nobody was asked about is deleted with its group',
  parity: 'match',

  setup: twoGroups,
  command: { verb: 'merge_category_group', payload: { source_id: GROUP_FOOD, target_id: GROUP_HOUSEHOLD, plan: groupPlan({ children: groupPlan().children.slice(1) }), user_id: USER } },
  expect: { outcome: 'refused', error: 'merge_plan_out_of_date' },

  state: [
    categoryShape(GROUP_FOOD, 'Food:expense:sub:0002:-:active'),
    budgetFiledAs(HOUSEHOLD_FRUIT_BUDGET, 'Fruit/Fruit'),
    auditShape('NONE'),
  ],
};
