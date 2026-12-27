import { USER, EVERYDAY, pastPrices, investmentShape, LISTED_HOLDING, balanceIdentityHolds, twoTrades } from './_shared.mjs';

export default {
  invariant: 'B-3',
  title: 'a typed price for an earlier day is kept and the holding’s latest does not move',
  design: 'services/api/investmentService.ts recordManualPrice: the later-price check',
  consequence: 'filling in last month would otherwise value today’s portfolio at last month’s price',
  parity: 'match',

  setup: twoTrades,
  command: { verb: 'record_investment_price', payload: { user_id: USER, price: { symbol: 'AAAA.L', price_date: '2024-05-01', price: '30', currency: 'GBP' } } },
  expect: { outcome: 'ok' },
  result: { repriced: 0 },
  state: [
    pastPrices('AAAA.L:2024-05-01:30.00000000:manual AAAA.L:2024-06-01:32.77500000:trade'),
    investmentShape(LISTED_HOLDING, 'AAAA.L:A Listed Company plc:100.00000000:3277.50:40.00000000:32.77500000:stock:GBP:2024-06-01:0001:held in the ISA'),
    balanceIdentityHolds(EVERYDAY),
  ],
};
