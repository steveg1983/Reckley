import { USER, EVERYDAY, trades, pastPrices, balanceIdentityHolds, twoTrades } from './_shared.mjs';

export default {
  invariant: 'B-3',
  title: 'a deleted holding takes that portfolio’s trades of it, and past prices stay',
  design: 'services/api/investmentService.ts deleteEventsFor',
  consequence: 'the same share may be held in another account, which still needs its prices',
  parity: 'match',

  setup: twoTrades,
  command: { verb: 'delete_investment_events', payload: { user_id: USER, account_id: EVERYDAY, symbol: 'AAAA.L' } },
  expect: { outcome: 'ok' },
  result: { removed: 2 },
  state: [
    trades('NONE'),
    pastPrices('AAAA.L:2024-06-01:32.77500000:trade'),
    balanceIdentityHolds(EVERYDAY),
  ],
};
