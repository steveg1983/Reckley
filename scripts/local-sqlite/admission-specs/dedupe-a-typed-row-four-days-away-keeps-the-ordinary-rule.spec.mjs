import { ACCOUNT, held, incoming } from './_shared.mjs';

export default {
  invariant: 'TS-I7',
  title: 'the wider match is for entered rows only: a typed row four days away is nothing',
  design: 'src/utils/statementDuplicates.ts: rows of any other origin, and of none, keep '
    + 'POSSIBLE_MATCH_DAYS = 3 (owner, 2 Dec 2026)',
  consequence: 'every hand-typed payment would start swallowing a separate payment of the same '
    + 'amount up to five days away',
  parity: 'match',

  command: {
    verb: 'plan_statement_duplicates',
    payload: {
      account_id: ACCOUNT,
      incoming: [incoming({ date: '2027-02-11', amount: '-20.00', description: 'WINDOW CLEANER LTD' })],
      held: [held({ id: 'typed', date: '2027-02-07', amount: '-20.00', description: 'Window cleaner', origin: 'typed' })],
    },
  },

  expect: { outcome: 'ok' },
  result: { certain: [], close: [], possible: [] },
};
