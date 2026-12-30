import { USER, MERGE_SOURCE, MERGE_TARGET, mergeablePair, expectedAndForecastOnTheSource, forecastOnTheTarget, setups, rowCount } from './_shared.mjs';

export default {
  invariant: 'U-1',
  title: 'a category holds one forecast figure, and the one that stays keeps its own',
  design: 'forecast_adjustments_one_per_category; 20261229180000 absorb_category step 6',
  consequence: 'the merge fails on a unique key the person cannot see, or their figure is replaced',
  parity: 'match',

  setup: setups(mergeablePair, expectedAndForecastOnTheSource, forecastOnTheTarget),
  command: { verb: 'merge_categories', payload: { source_id: MERGE_SOURCE, target_id: MERGE_TARGET, user_id: USER } },
  expect: { outcome: 'ok' },

  state: [
    rowCount('forecasts', 'forecast_adjustments', '1'),
    rowCount('the one kept', 'forecast_adjustments', '1', `category_id = '${MERGE_TARGET}' AND monthly_minor = 9900`),
  ],
};
