import {
  USER, EVERYDAY, CORNER_SHOP, balanceOf, balanceIdentityHolds, rowExists, auditRowsForDelete,
} from './_shared.mjs';
import { trashEntries } from './_trash.mjs';

// The old delete under a new name: for the app taking back a row it wrote a
// moment ago and could not finish, which was never the person's to miss.
export default {
  invariant: 'UNDO-2',
  title: 'a row taken back for good leaves no Trash entry, and still moves the balance and audits it',
  design: 'delete_transaction_for_good 20261204090000: the 20260610150000 body of delete_transaction_atomic under a new name',
  consequence: 'a half-written row the app takes back would otherwise sit in the Trash as something the person deleted',
  parity: 'match',

  command: { verb: 'delete_transaction_for_good', payload: { id: CORNER_SHOP, user_id: USER } },

  expect: { outcome: 'ok' },
  result: { id: CORNER_SHOP, amount: '-25.00' },

  state: [
    rowExists(CORNER_SHOP, '0'),
    balanceOf(EVERYDAY, '0.00'),
    balanceIdentityHolds(EVERYDAY),
    auditRowsForDelete(CORNER_SHOP, '1'),
    trashEntries('0'),
  ],
};
