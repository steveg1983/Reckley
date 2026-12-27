import { USER, EVERYDAY, trades, balanceIdentityHolds, twoTrades } from './_shared.mjs';

const NEW_TRADE = 'e0000000-0000-0000-0000-0000000000f1';

export default {
  invariant: 'B-3',
  title: 'a buy keeps units and price to eight places, money to two and its rate to ten',
  design: 'services/api/investmentService.ts recordEvent',
  consequence: 'a trade that lost a place would fold to a different holding on the two editions',
  parity: 'match',

  setup: twoTrades,
  command: { verb: 'record_investment_event', payload: { user_id: USER, event: { id: NEW_TRADE, account_id: EVERYDAY, symbol: 'AAAA.L', security_name: 'A Listed Company plc', event_date: '2024-07-01', kind: 'buy', quantity: '0.00000001', price: '32.775', fees: '1.00', amount: '10.00', currency: 'GBP', fx_rate: '0.7912345678' } } },
  expect: { outcome: 'ok' },
  result: { quantity: '0.00000001', price: '32.77500000', fees: '1.00', amount: '10.00', fx_rate: '0.7912345678', split_from: null, source: 'manual', source_ref: null },
  state: [
    trades('2024-06-01:buy:1972.45 2024-06-01:buy:1311.00 2024-07-01:buy:10.00'),
    balanceIdentityHolds(EVERYDAY),
  ],
};
