import { USER, EVERYDAY, trades, pastPrices, FIRST_TRADE, balanceIdentityHolds, twoTrades } from './_shared.mjs';

export default {
  invariant: 'B-3',
  title: 'deleting one of two trades on a day leaves the price the other still asserts',
  design: 'services/api/investmentService.ts deleteEvent',
  consequence: 'a missing price would leave the day unvalued though a trade that day says what it was',
  parity: 'match',

  setup: twoTrades,
  command: { verb: 'delete_investment_event', payload: { user_id: USER, id: FIRST_TRADE } },
  expect: { outcome: 'ok' },
  result: { event_date: '2024-06-01', kind: 'buy', quantity: '60.00000000', amount: '1972.45', symbol: 'AAAA.L' },
  state: [
    trades('2024-06-01:buy:1311.00'),
    pastPrices('AAAA.L:2024-06-01:32.77500000:trade'),
    balanceIdentityHolds(EVERYDAY),
  ],
};
