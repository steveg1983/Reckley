// ACROSS THE FILE, NOT A ROW AT A TIME (the CSV importer's history, 11 Sep
// 2026, and the shared rule since 2 Dec 2026). Banks export newest first, so a
// fee dated the day after a held payment is read BEFORE the payment's own
// line. Row at a time, the fee claimed the held row and the payment imported
// as new; the fee, which WAS new, was the one left out.
import { ACCOUNT, held, incoming } from './_shared.mjs';

export default {
  invariant: 'TS-I7',
  title: 'every same-day pair is taken before any pair a day apart, across the whole file',
  design: 'src/utils/statementDuplicates.ts — the amount rule passes by day gap 0, 1, 2, 3',
  consequence: 'the wrong one of two rows is left out: the real new charge vanishes and the '
    + 'held payment is recorded twice',
  parity: 'match',

  command: {
    verb: 'plan_statement_duplicates',
    payload: {
      account_id: ACCOUNT,
      incoming: [
        incoming({ date: '2027-05-22', amount: '-2.00', description: 'MONTHLY ACCOUNT FEE' }),
        incoming({ date: '2027-05-21', amount: '-2.00', description: 'TOWN CAR PARK' }),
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
      held_cleared: false, basis: 'amount-and-date', day_gap: 0, description_similarity: 1,
      wording_affinity: 1,
    }],
    possible: [],
  },
};
