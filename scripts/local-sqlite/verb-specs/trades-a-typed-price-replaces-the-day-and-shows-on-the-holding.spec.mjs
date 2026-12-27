import { USER, EVERYDAY, pastPrices, investmentShape, LISTED_HOLDING, balanceIdentityHolds, twoTrades } from './_shared.mjs';

export default {
  invariant: 'B-3',
  title: 'a typed price replaces what the day had and becomes the holding’s latest',
  design: 'services/api/investmentService.ts recordManualPrice',
  consequence: 'a person who corrected a price would go on seeing the wrong one',
  parity: 'match',

  setup: twoTrades,
  command: { verb: 'record_investment_price', payload: { user_id: USER, price: { symbol: 'AAAA.L', price_date: '2024-06-01', price: '33.5', currency: 'GBP' } } },
  expect: { outcome: 'ok' },
  result: { repriced: 1 },
  state: [
    pastPrices('AAAA.L:2024-06-01:33.50000000:manual'),
    investmentShape(LISTED_HOLDING, 'AAAA.L:A Listed Company plc:100.00000000:3277.50:33.50000000:32.77500000:stock:GBP:2024-06-01:0001:held in the ISA'),
    balanceIdentityHolds(EVERYDAY),
  ],
};
