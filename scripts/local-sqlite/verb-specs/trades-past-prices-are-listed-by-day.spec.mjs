import { USER, EVERYDAY, balanceIdentityHolds, twoTrades } from './_shared.mjs';

export default {
  invariant: 'B-3',
  title: 'past prices come back with their day, their currency and where they came from',
  design: 'services/api/investmentService.ts listPrices',
  consequence: 'the register reconciles against these, so one with no source could not say whose word it is',
  parity: 'match',

  setup: twoTrades,
  command: { verb: 'list_investment_prices', payload: { user_id: USER, symbol: 'AAAA.L' } },
  expect: { outcome: 'ok' },
  result: {
    investment_prices: [
      { symbol: 'AAAA.L', price_date: '2024-06-01', price: '32.77500000', currency: 'GBP', source: 'trade' },
    ],
  },
  state: [
    balanceIdentityHolds(EVERYDAY),
  ],
};
