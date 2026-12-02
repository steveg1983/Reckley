// The day gap decides before the wording does: a pass never looks at a pair
// further apart while a nearer one is free, however much better its words are.
import { ACCOUNT, held, incoming } from './_shared.mjs';

export default {
  invariant: 'TS-I7',
  title: 'a close pairing is taken before a possible one, whatever the words or the file order',
  design: 'src/utils/statementDuplicates.ts — the passes run 0, 1, 2, 3; wording orders pairs '
    + 'only within one pass',
  consequence: 'letting the words outrank the calendar would pair a payment with a row two '
    + 'days away while its same-week twin imported as new',
  parity: 'match',

  command: {
    verb: 'plan_statement_duplicates',
    payload: {
      account_id: ACCOUNT,
      incoming: [
        incoming({ date: '2027-05-23', amount: '-2.00', description: 'TOWN CAR PARK' }),
        incoming({ date: '2027-05-22', amount: '-2.00', description: 'MONTHLY ACCOUNT FEE' }),
      ],
      held: [held({ id: 'parking', date: '2027-05-21', amount: '-2.00', description: 'Town car park' })],
    },
  },

  expect: { outcome: 'ok' },
  result: {
    certain: [],
    close: [{
      incoming_index: 1, fit_id: null, held_id: 'parking',
      held_description: 'Town car park', held_date: '2027-05-21', held_amount: '-2.00',
      held_cleared: false, basis: 'amount-and-date', day_gap: 1, description_similarity: 0,
      wording_affinity: 0,
    }],
    possible: [],
  },
};
