import { USER, GROUP_FOOD, GROUP_HOUSEHOLD, HOUSEHOLD_FRUIT_BUDGET, twoGroups, groupPlan, setups, categoryShape, budgetFiledAs, auditShape } from './_shared.mjs';

const builtInHousehold = {
  sqlite: `UPDATE categories SET is_system = 1 WHERE id = '${GROUP_HOUSEHOLD}';`,
  postgres: `UPDATE public.categories SET is_system = true WHERE id = '${GROUP_HOUSEHOLD}';`,
};

export default {
  invariant: 'C-12',
  title: 'a built-in group the app uses is never the one joined',
  design: 'merge_category_group 20261229180000',
  consequence: 'a person\'s categories disappear into a group the app keeps for itself',
  parity: 'match',

  setup: setups(twoGroups, builtInHousehold),
  command: { verb: 'merge_category_group', payload: { source_id: GROUP_FOOD, target_id: GROUP_HOUSEHOLD, plan: groupPlan(), user_id: USER } },
  expect: { outcome: 'refused', error: 'merge_target_is_system_category' },

  state: [
    categoryShape(GROUP_FOOD, 'Food:expense:sub:0002:-:active'),
    budgetFiledAs(HOUSEHOLD_FRUIT_BUDGET, 'Fruit/Fruit'),
    auditShape('NONE'),
  ],
};
