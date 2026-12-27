import { USER, EVERYDAY, trades, balanceIdentityHolds, twoTrades } from './_shared.mjs';

const NEW_TRADE = 'e0000000-0000-0000-0000-0000000000f1';

export default {
  invariant: 'B-3',
  title: 'an imported trade already here is left alone, and only new rows are counted',
  design: 'services/api/investmentService.ts importEvents: upsert, ignoreDuplicates',
  consequence: 'a second run of one Money file would double every holding in it',
  parity: 'match',

  setup: twoTrades,
  command: { verb: 'import_investment_events', payload: { user_id: USER, events: [
    { id: NEW_TRADE, account_id: EVERYDAY, symbol: 'AAAA.L', security_name: 'A Listed Company plc', event_date: '2024-07-01', kind: 'buy', quantity: '1', amount: '10.00', currency: 'GBP', source_ref: 'guid-1' },
    { account_id: EVERYDAY, symbol: 'AAAA.L', security_name: 'A Listed Company plc', event_date: '2024-07-02', kind: 'buy', quantity: '1', amount: '11.00', currency: 'GBP', source_ref: 'guid-1' },
  ] } },
  expect: { outcome: 'ok' },
  result: { inserted: 1 },
  state: [
    trades('2024-06-01:buy:1972.45 2024-06-01:buy:1311.00 2024-07-01:buy:10.00'),
    balanceIdentityHolds(EVERYDAY),
  ],
};
