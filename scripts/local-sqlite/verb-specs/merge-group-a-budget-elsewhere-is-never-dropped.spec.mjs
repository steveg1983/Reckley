import { USER, GROUP_FOOD, GROUP_HOUSEHOLD, HOUSEHOLD_FRUIT_BUDGET, twoGroups, groupPlan, mergeablePair, budgetOnTheSource, BUDGET, setups, categoryShape, budgetFiledAs, auditShape } from './_shared.mjs';

export default {
  invariant: 'C-12',
  title: 'only a budget this merge is about may be dropped by it, and the ones already dropped come back',
  design: 'merge_category_group 20261229180000',
  consequence: 'a stale page deletes a budget the person never saw',
  parity: 'match',

  setup: setups(twoGroups, mergeablePair, budgetOnTheSource),
  command: { verb: 'merge_category_group', payload: { source_id: GROUP_FOOD, target_id: GROUP_HOUSEHOLD, plan: groupPlan({ drop_budget_ids: [HOUSEHOLD_FRUIT_BUDGET, BUDGET] }), user_id: USER } },
  expect: { outcome: 'refused', error: 'merge_plan_out_of_date' },

  state: [
    categoryShape(GROUP_FOOD, 'Food:expense:sub:0002:-:active'),
    budgetFiledAs(HOUSEHOLD_FRUIT_BUDGET, 'Fruit/Fruit'),
    auditShape('NONE'),
  ],
};
