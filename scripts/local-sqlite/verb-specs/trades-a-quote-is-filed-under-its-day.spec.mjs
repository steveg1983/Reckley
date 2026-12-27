import { USER, EVERYDAY, pastPrices, balanceIdentityHolds, twoTrades } from './_shared.mjs';

export default {
  invariant: 'B-3',
  title: 'a fetched price is also kept under its own day, for held securities only',
  design: 'services/api/investmentService.ts applyQuotes: the investment_prices upsert',
  consequence: 'the snapshot is overwritten at every refresh, so without this no edition could say what a holding was worth last month',
  parity: 'match',

  setup: twoTrades,
  command: { verb: 'apply_investment_prices', payload: { user_id: USER, quotes: [
    { symbol: 'AAAA.L', price: '41', as_of: '2024-07-01T16:35:00.000Z' },
    { symbol: 'NOBODY.L', price: '1', as_of: '2024-07-01T16:35:00.000Z' },
  ] } },
  expect: { outcome: 'ok' },
  result: { repriced: 1 },
  state: [
    pastPrices('AAAA.L:2024-06-01:32.77500000:trade AAAA.L:2024-07-01:41.00000000:quote'),
    balanceIdentityHolds(EVERYDAY),
  ],
};
