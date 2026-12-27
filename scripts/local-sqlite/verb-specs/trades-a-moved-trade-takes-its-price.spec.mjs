import { USER, EVERYDAY, trades, pastPrices, FIRST_TRADE, balanceIdentityHolds, twoTrades } from './_shared.mjs';

export default {
  invariant: 'B-3',
  title: 'moving a trade moves the price it asserted, and says which day it left',
  design: 'services/api/investmentService.ts moveEventDate',
  consequence: 'a price left on the old day would value the holding by a trade that never happened then',
  parity: 'match',

  setup: twoTrades,
  command: { verb: 'move_investment_event_date', payload: { user_id: USER, id: FIRST_TRADE, event_date: '2024-06-09' } },
  expect: { outcome: 'ok' },
  result: { previous_date: '2024-06-01' },
  state: [
    trades('2024-06-01:buy:1311.00 2024-06-09:buy:1972.45'),
    pastPrices('AAAA.L:2024-06-09:32.77500000:trade'),
    balanceIdentityHolds(EVERYDAY),
  ],
};
