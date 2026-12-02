import { ACCOUNT, held, incoming } from './_shared.mjs';

export default {
  invariant: 'TS-I7',
  title: 'a row entered from an expected item is the same money up to five days away',
  design: 'src/utils/statementDuplicates.ts, EXPECTED_ENTRY_MATCH_DAYS = 5: a row made from a '
    + 'prediction "remembers it and gets a wider match (a few days)" (owner, 2 Dec 2026)',
  consequence: 'the payment the person entered by hand imports a second time when the bank '
    + 'dates it later, and the register shows it twice',
  parity: 'match',

  command: {
    verb: 'plan_statement_duplicates',
    payload: {
      account_id: ACCOUNT,
      incoming: [incoming({ date: '2027-02-12', amount: '-20.00', description: 'WINDOW CLEANER LTD' })],
      held: [held({ id: 'entered', date: '2027-02-07', amount: '-20.00', description: 'Window cleaner', origin: 'expected' })],
    },
  },

  expect: { outcome: 'ok' },
  result: {
    certain: [],
    close: [{
      incoming_index: 0, fit_id: null, held_id: 'entered',
      held_description: 'Window cleaner', held_date: '2027-02-07',
      held_amount: '-20.00', held_cleared: false, basis: 'expected-entry',
      day_gap: 5, description_similarity: 0.6666666666666666, wording_affinity: 1,
    }],
    possible: [],
  },
};
