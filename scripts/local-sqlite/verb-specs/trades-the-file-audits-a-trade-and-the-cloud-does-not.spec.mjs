import { USER, EVERYDAY, FIRST_TRADE, auditTrailFor, balanceIdentityHolds, twoTrades } from './_shared.mjs';

export default {
  invariant: 'B-3',
  title: 'a trade’s life is audited on a device and nowhere in the cloud',
  design: 'DESIGN.md §5 divergence 10, inherited from the holdings the trades belong to',
  consequence: 'which trades there are decides what a portfolio is worth, and "what changed that" is the question the trail answers',
  parity: 'divergent',
  reason: 'the cloud has no function to write an audit row from: InvestmentService writes the table directly over PostgREST. DESIGN.md §5 divergence 10, inherited rather than decided again here',

  setup: twoTrades,
  command: { verb: 'delete_investment_event', payload: { user_id: USER, id: FIRST_TRADE } },
  expect: { outcome: 'ok' },
  state: [
    auditTrailFor('investment_event', { sqlite: 'delete', postgres: 'NONE' }),
    balanceIdentityHolds(EVERYDAY),
  ],
};
