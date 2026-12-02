// The 2-day side of the close/possible boundary (owner, 2 Dec 2026). Restates
// the old negative-window spec, whose point was that no input may switch the
// rule off: there is no input now, and two days is asked about, never dropped
// silently and never ignored.
import { ACCOUNT, held, incoming } from './_shared.mjs';

export default {
  invariant: 'TS-I7',
  title: 'two days apart is possible: offered to a person, not decided for them',
  design: 'src/utils/statementDuplicates.ts — CLOSE_MATCH_DAYS = 1, POSSIBLE_MATCH_DAYS = 3',
  consequence: 'a close verdict two days out would leave out a genuine repeat payment with '
    + 'nobody asked; no verdict at all would import a late-settling row twice',
  parity: 'match',

  command: {
    verb: 'plan_statement_duplicates',
    payload: {
      account_id: ACCOUNT,
      incoming: [incoming({ date: '2027-02-07', amount: '-20.00', description: 'Cash', fit_id: 'fit-1' })],
      held: [held({ id: 'two-days', date: '2027-02-09', amount: '-20.00', description: 'Cash' })],
    },
  },

  expect: { outcome: 'ok' },
  result: {
    certain: [],
    close: [],
    possible: [{
      incoming_index: 0, fit_id: 'fit-1', held_id: 'two-days',
      held_description: 'Cash', held_date: '2027-02-09', held_amount: '-20.00',
      held_cleared: false, basis: 'amount-and-date', day_gap: 2, description_similarity: 1,
      wording_affinity: 1,
    }],
  },
};
