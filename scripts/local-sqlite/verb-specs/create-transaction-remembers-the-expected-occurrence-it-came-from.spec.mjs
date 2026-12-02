import { USER, EVERYDAY, balanceIdentityHolds } from './_shared.mjs';

const NEW_ROW = '70000000-0000-0000-0000-0000000000c1';
const ITEM = '70000000-0000-0000-0000-0000000000c2';

// "Enter it now" (owner, 2 Dec 2026): a row made from an expected occurrence
// remembers it, so the app can count that occurrence met by the row whatever
// its date or amount, and the importers can give the row a wider match.
// 20261203090000 carries the four columns through create_transaction_atomic;
// schema version 6 carries them through the crate's create. Both answers
// project them, and both must agree to the character.
export default {
  invariant: 'I-9',
  title: 'a row entered from an expected item remembers the occurrence, on both engines',
  design: '20261203090000_transaction_origin.sql: origin and the occurrence an expected entry remembers',
  consequence: 'without it, an occurrence entered with another date or amount stays expected beside the row that paid it',
  parity: 'match',

  command: {
    verb: 'create_transaction',
    payload: {
      id: NEW_ROW,
      user_id: USER,
      account_id: EVERYDAY,
      description: 'Window cleaner',
      amount: '-20.00',
      type: 'expense',
      date: '2024-03-02',
      origin: 'expected',
      origin_expected_item_id: ITEM,
      origin_occurrence_date: '2024-02-28',
    },
  },

  expect: { outcome: 'ok' },
  result: {
    origin: 'expected',
    origin_expected_item_id: ITEM,
    origin_pattern_subject: null,
    origin_occurrence_date: '2024-02-28',
  },

  state: [
    // Origin is information, never money: the balance moves by the amount alone.
    balanceIdentityHolds(EVERYDAY),
    {
      name: 'rows_with_an_origin',
      sqlite: 'SELECT COUNT(*) FROM transactions WHERE origin IS NOT NULL',
      postgres: 'SELECT COUNT(*) FROM public.transactions WHERE origin IS NOT NULL',
      expect: '1',
    },
  ],
};
