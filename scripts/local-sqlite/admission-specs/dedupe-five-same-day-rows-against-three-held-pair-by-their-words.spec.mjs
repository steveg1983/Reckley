// Five payments of the same amount on one day; the register holds three. The
// three left out must be the three the register names, not the first three in
// the file. A row at a time, a stranger took a held payee and the payee's own
// line imported beside it (the CSV importer's history, 11 Sep 2026).
import { ACCOUNT, held, incoming } from './_shared.mjs';

const fileRow = (description) => incoming({ date: '2027-05-05', amount: '10.00', description });

export default {
  invariant: 'TS-I7',
  title: 'within one pass the best wording is paired first, across the whole file',
  design: 'src/utils/statementDuplicates.ts — wordingAffinity orders the pairs of a pass; '
    + 'crates/.../text.rs Score orders the same ratios exactly',
  consequence: 'the two rows that import are the wrong two, and a person deletes a real '
    + 'payment as a double',
  parity: 'match',

  command: {
    verb: 'plan_statement_duplicates',
    payload: {
      account_id: ACCOUNT,
      incoming: [
        fileRow('A WALKER , DINNER , FP 02/05/27'),
        fileRow('B FINCH , VIA MOBILE - PYMT'),
        fileRow('DUNN P & Q , HOLIDAY , VIA MOBILE'),
        fileRow('ROSE TALLIS , THEATRE , FP 02/05/27'),
        fileRow('IVY MARSH , FOOD , FP 02/05/27 0819'),
      ],
      held: [
        held({ id: 'dunn', date: '2027-05-05', amount: '10.00', description: 'PETRA DUNN' }),
        held({ id: 'tallis', date: '2027-05-05', amount: '10.00', description: 'ROSE TALLIS' }),
        held({ id: 'marsh', date: '2027-05-05', amount: '10.00', description: 'IVY MARSH' }),
      ],
    },
  },

  expect: { outcome: 'ok' },
  result: {
    certain: [],
    // The two strangers (index 0 and 1) are left to import.
    close: [
      {
      incoming_index: 2, fit_id: null, held_id: 'dunn',
      held_description: 'PETRA DUNN', held_date: '2027-05-05', held_amount: '10.00',
      held_cleared: false, basis: 'amount-and-date', day_gap: 0, description_similarity: 0.2,
      wording_affinity: 0.5,
    },
      {
      incoming_index: 3, fit_id: null, held_id: 'tallis',
      held_description: 'ROSE TALLIS', held_date: '2027-05-05', held_amount: '10.00',
      held_cleared: false, basis: 'amount-and-date', day_gap: 0, description_similarity: 0.6666666666666666,
      wording_affinity: 1,
    },
      {
      incoming_index: 4, fit_id: null, held_id: 'marsh',
      held_description: 'IVY MARSH', held_date: '2027-05-05', held_amount: '10.00',
      held_cleared: false, basis: 'amount-and-date', day_gap: 0, description_similarity: 0.5,
      wording_affinity: 1,
    },
    ],
    possible: [],
  },
};
