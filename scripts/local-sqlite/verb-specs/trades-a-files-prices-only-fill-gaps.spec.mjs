import { USER, EVERYDAY, pastPrices, balanceIdentityHolds, twoTrades } from './_shared.mjs';

export default {
  invariant: 'B-3',
  title: 'an imported price fills a day with none and never replaces one',
  design: 'services/api/investmentService.ts importPriceHistory: ignoreDuplicates',
  consequence: 'an old file would overwrite prices a person typed',
  parity: 'match',

  setup: twoTrades,
  command: { verb: 'import_investment_prices', payload: { user_id: USER, source: 'import', prices: [
    { symbol: 'AAAA.L', price_date: '2024-06-01', price: '1', currency: 'GBP' },
    { symbol: 'AAAA.L', price_date: '2024-06-02', price: '2', currency: 'GBP' },
  ] } },
  expect: { outcome: 'ok' },
  result: { inserted: 1 },
  state: [
    pastPrices('AAAA.L:2024-06-01:32.77500000:trade AAAA.L:2024-06-02:2.00000000:import'),
    balanceIdentityHolds(EVERYDAY),
  ],
};
