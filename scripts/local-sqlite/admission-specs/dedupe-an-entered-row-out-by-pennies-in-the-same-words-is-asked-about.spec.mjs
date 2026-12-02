import { ACCOUNT, held, incoming } from './_shared.mjs';

export default {
  invariant: 'TS-I7',
  title: 'the same words as an entered row with the amount out by pennies is asked about',
  design: 'src/utils/statementDuplicates.ts, EXPECTED_ENTRY_PENNIES = 99: a wording match a '
    + 'little off the penny is doubt, never a merge (owner, 2 Dec 2026)',
  consequence: 'silently either the bank figure is lost, or the entered row sits beside it as a '
    + 'second payment nobody was told about',
  parity: 'match',

  command: {
    verb: 'plan_statement_duplicates',
    payload: {
      account_id: ACCOUNT,
      incoming: [incoming({ date: '2027-02-09', amount: '-20.40', description: 'CARD PAYMENT WINDOW CLEANER' })],
      held: [held({ id: 'entered', date: '2027-02-07', amount: '-20.00', description: 'Window cleaner', origin: 'expected' })],
    },
  },

  expect: { outcome: 'ok' },
  result: {
    certain: [],
    close: [],
    possible: [{
      incoming_index: 0, fit_id: null, held_id: 'entered',
      held_description: 'Window cleaner', held_date: '2027-02-07',
      held_amount: '-20.00', held_cleared: false, basis: 'expected-doubt',
      day_gap: 2, description_similarity: 0.5, wording_affinity: 1,
    }],
  },
};
