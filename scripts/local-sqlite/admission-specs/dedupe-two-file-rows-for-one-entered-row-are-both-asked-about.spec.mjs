import { ACCOUNT, held, incoming } from './_shared.mjs';

export default {
  invariant: 'TS-I7',
  title: 'two file rows that could be one entered row: neither is decided, both are asked about',
  design: 'src/utils/statementDuplicates.ts: "asking when in doubt, never silently" '
    + '(owner, 2 Dec 2026); basis expected-doubt is imported unless the person leaves it out',
  consequence: 'a wrong pairing leaves out a real payment and keeps its twin, with nobody asked',
  parity: 'match',

  command: {
    verb: 'plan_statement_duplicates',
    payload: {
      account_id: ACCOUNT,
      incoming: [
        incoming({ date: '2027-02-10', amount: '-20.00', description: 'WINDOW CLEANER LTD' }),
        incoming({ date: '2027-02-11', amount: '-20.00', description: 'WINDOW CLEANER LTD' }),
      ],
      held: [held({ id: 'entered', date: '2027-02-07', amount: '-20.00', description: 'Window cleaner', origin: 'expected' })],
    },
  },

  expect: { outcome: 'ok' },
  result: {
    certain: [],
    close: [],
    possible: [
      {
        incoming_index: 0, fit_id: null, held_id: 'entered',
        held_description: 'Window cleaner', held_date: '2027-02-07',
        held_amount: '-20.00', held_cleared: false, basis: 'expected-doubt',
        day_gap: 3, description_similarity: 0.6666666666666666, wording_affinity: 1,
      },
      {
        incoming_index: 1, fit_id: null, held_id: 'entered',
        held_description: 'Window cleaner', held_date: '2027-02-07',
        held_amount: '-20.00', held_cleared: false, basis: 'expected-doubt',
        day_gap: 4, description_similarity: 0.6666666666666666, wording_affinity: 1,
      },
    ],
  },
};
