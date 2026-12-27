import { USER, EVERYDAY, pastPrices, balanceIdentityHolds, twoTrades } from './_shared.mjs';

export default {
  invariant: 'B-3',
  title: 'a trade nobody has is refused by name, not answered as done',
  design: 'services/api/investmentService.ts deleteEvent: maybeSingle, then throw',
  consequence: 'the page undoes the ledger row beside a trade only once the trade is known to have gone',
  parity: 'match',

  setup: twoTrades,
  command: { verb: 'delete_investment_event', payload: { user_id: USER, id: 'e0000000-0000-0000-0000-0000000000ff' } },
  expect: { outcome: 'refused', error: 'investment_event_not_found' },
  state: [
    pastPrices('AAAA.L:2024-06-01:32.77500000:trade'),
    balanceIdentityHolds(EVERYDAY),
  ],
};
