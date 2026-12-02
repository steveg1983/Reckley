// The 1-day side of the close/possible boundary (owner, 2 Dec 2026). Restates
// the old zero-window spec: the window is no longer the caller's to choose,
// and the day after is decided rather than offered.
import { ACCOUNT, held, incoming } from './_shared.mjs';

export default {
  invariant: 'TS-I7',
  title: 'one day apart is close: a duplicate, not a question',
  design: 'src/utils/statementDuplicates.ts — CLOSE_MATCH_DAYS = 1',
  consequence: 'a statement row the bank dated a day after the register would otherwise be '
    + 'put to a person as a maybe, on every re-import of an overlapping statement',
  parity: 'match',

  command: {
    verb: 'plan_statement_duplicates',
    payload: {
      account_id: ACCOUNT,
      incoming: [incoming({ date: '2027-02-07', amount: '-20.00', description: 'Cash', fit_id: 'fit-1' })],
      held: [held({ id: 'next-day', date: '2027-02-08', amount: '-20.00', description: 'Cash' })],
    },
  },

  expect: { outcome: 'ok' },
  result: {
    certain: [],
    close: [{
      incoming_index: 0, fit_id: 'fit-1', held_id: 'next-day',
      held_description: 'Cash', held_date: '2027-02-08', held_amount: '-20.00',
      held_cleared: false, basis: 'amount-and-date', day_gap: 1, description_similarity: 1,
      wording_affinity: 1,
    }],
    possible: [],
  },
};
