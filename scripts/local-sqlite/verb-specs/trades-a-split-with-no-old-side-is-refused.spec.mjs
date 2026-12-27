import { USER, EVERYDAY, trades, balanceIdentityHolds, twoTrades } from './_shared.mjs';

const NEW_TRADE = 'e0000000-0000-0000-0000-0000000000f1';

export default {
  invariant: 'B-3',
  title: 'a split says how many new for how many old, or it is not stored',
  design: 'investment_events_split_shape, 20261204150000',
  consequence: 'half a ratio cannot be folded, and a fold that guessed one would multiply a holding by it',
  parity: 'match',

  setup: twoTrades,
  command: { verb: 'record_investment_event', payload: { user_id: USER, event: { id: NEW_TRADE, account_id: EVERYDAY, symbol: 'AAAA.L', security_name: 'A Listed Company plc', event_date: '2024-07-01', kind: 'split', quantity: '2', amount: '0', currency: 'GBP' } } },
  expect: { outcome: 'refused', error: 'investment_events_split_shape' },
  state: [
    trades('2024-06-01:buy:1972.45 2024-06-01:buy:1311.00'),
    balanceIdentityHolds(EVERYDAY),
  ],
};
