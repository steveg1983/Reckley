import { USER, MERGE_SOURCE, MERGE_TARGET, mergeablePair, expectedAndForecastOnTheSource, setups, rowCount } from './_shared.mjs';

// Two tables learned to name a category after merge_categories was written. The
// foreign key blanked the first and its cascade deleted the second.
export default {
  invariant: 'U-1',
  title: 'an expected item and a forecast figure follow the category they name',
  design: '20261229180000 absorb_category steps 5 and 6',
  consequence: 'an expected item silently loses its category and a figure somebody typed is deleted',
  parity: 'match',

  setup: setups(mergeablePair, expectedAndForecastOnTheSource),
  command: { verb: 'merge_categories', payload: { source_id: MERGE_SOURCE, target_id: MERGE_TARGET, user_id: USER } },
  expect: { outcome: 'ok' },

  state: [
    rowCount('expected on target', 'expected_items', '1', `category_id = '${MERGE_TARGET}'`),
    rowCount('forecast on target', 'forecast_adjustments', '1', `category_id = '${MERGE_TARGET}' AND monthly_minor = 1500`),
  ],
};
