// Two held rows whose wording scores the same ratio reached two different
// ways: 1 of 2 words (a share) and 2 of 4 (an overlap and a share). The
// TypeScript divides, the port cross-multiplies; both must call it a TIE and
// hand it to register order, or the two engines pair different rows.
import { ACCOUNT, held, incoming } from './_shared.mjs';

export default {
  invariant: 'TS-I7',
  title: 'equal scores tie exactly, and a tie goes to register order',
  design: 'src/utils/statementDuplicates.ts — ties by file order then register order; '
    + 'crates/wealth-core/src/admission/text.rs — Score',
  consequence: 'an engine that saw 1/2 and 2/4 as different numbers would pair a different '
    + 'held row from the other, and the review list would name the wrong payment',
  parity: 'match',

  command: {
    verb: 'plan_statement_duplicates',
    payload: {
      account_id: ACCOUNT,
      incoming: [incoming({ date: '2027-03-10', amount: '-30.00', description: 'ALPHA BETA' })],
      held: [
        // Listed first, so register order chooses it. An engine comparing the
        // two counts field by field would rank 2/4 above 1/2 and choose the
        // other one.
        held({ id: 'one-of-two', date: '2027-03-10', amount: '-30.00', description: 'ALPHA GAMMA' }),
        held({ id: 'two-of-four', date: '2027-03-10', amount: '-30.00', description: 'ALPHA BETA GAMMA DELTA' }),
      ],
    },
  },

  expect: { outcome: 'ok' },
  result: {
    certain: [],
    close: [{
      incoming_index: 0, fit_id: null, held_id: 'one-of-two',
      held_description: 'ALPHA GAMMA', held_date: '2027-03-10', held_amount: '-30.00',
      held_cleared: false, basis: 'amount-and-date', day_gap: 0,
      description_similarity: 0.3333333333333333,
      wording_affinity: 0.5,
    }],
    possible: [],
  },
};
