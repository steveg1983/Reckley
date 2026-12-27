import { USER, EVERYDAY, FIRST_TRADE, SECOND_TRADE, balanceIdentityHolds, twoTrades } from './_shared.mjs';

export default {
  invariant: 'B-3',
  title: 'trades come back oldest first, and within a day in the order they were recorded',
  design: 'services/api/investmentService.ts listEvents: order event_date, created_at',
  consequence: 'a part share sold after a split on the same day would be folded before it',
  parity: 'match',

  setup: twoTrades,
  command: { verb: 'list_investment_events', payload: { user_id: USER, account_id: EVERYDAY } },
  expect: { outcome: 'ok' },
  result: {
    investment_events: [
      { id: FIRST_TRADE, quantity: '60.00000000', fees: '5.95', amount: '1972.45' },
      { id: SECOND_TRADE, quantity: '40.00000000', fees: null, amount: '1311.00' },
    ].map((row) => ({
      user_id: USER, account_id: EVERYDAY, symbol: 'AAAA.L', security_name: 'A Listed Company plc',
      event_date: '2024-06-01', kind: 'buy', price: '32.77500000', currency: 'GBP', source: 'manual',
      source_ref: null, split_from: null, fx_rate: null, ...row,
    })),
  },
  state: [
    balanceIdentityHolds(EVERYDAY),
  ],
};
