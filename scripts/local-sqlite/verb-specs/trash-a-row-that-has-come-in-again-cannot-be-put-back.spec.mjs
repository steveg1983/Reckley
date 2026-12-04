import {
  USER, EVERYDAY, CORNER_SHOP, setups, balanceOf, balanceIdentityHolds, rowExists, rowsInAccount,
} from './_shared.mjs';
import { trashed, trashEntries } from './_trash.mjs';

const AGAIN = '70000000-0000-0000-0000-0000000000c1';

// The Corner shop row carried a file-import key, was deleted by hand, and the
// same file row was imported again. Putting the first copy back would count
// the money twice; both engines refuse by name and change nothing.
const keyed = {
  sqlite: `UPDATE transactions SET import_source = 'file-import', import_source_id = 'post:k:0'
            WHERE id = '${CORNER_SHOP}';`,
  postgres: `UPDATE public.transactions SET import_source = 'file-import', import_source_id = 'post:k:0'
              WHERE id = '${CORNER_SHOP}';`,
};
const cameInAgain = {
  sqlite: `INSERT INTO transactions (id, user_id, account_id, description, amount_minor, type, date,
                                     import_source, import_source_id)
           VALUES ('${AGAIN}', '${USER}', '${EVERYDAY}', 'Corner shop', -2500, 'expense', '2024-03-01',
                   'file-import', 'post:k:0');
           UPDATE accounts SET balance_minor = balance_minor - 2500 WHERE id = '${EVERYDAY}';`,
  postgres: `INSERT INTO public.transactions (id, user_id, account_id, description, amount, type, date,
                                              import_source, import_source_id)
             VALUES ('${AGAIN}', '${USER}', '${EVERYDAY}', 'Corner shop', -25.00, 'expense', '2024-03-01',
                     'file-import', 'post:k:0');
             UPDATE public.accounts SET balance = balance - 25.00 WHERE id = '${EVERYDAY}';`,
};

export default {
  invariant: 'UNDO-4',
  title: 'a row that has come in again since it was deleted cannot be put back, and the attempt changes nothing',
  design: 'restore_deleted_transaction 20261204090000: unique_violation on the INSERT becomes restore_would_duplicate',
  consequence: 'putting it back would count the same money twice',
  parity: 'match',

  setup: setups(keyed, trashed(CORNER_SHOP), cameInAgain),
  command: { verb: 'restore_deleted_transaction', payload: { id: CORNER_SHOP, user_id: USER } },

  expect: { outcome: 'refused', error: 'restore_would_duplicate' },

  state: [
    rowExists(CORNER_SHOP, '0'),
    rowsInAccount(EVERYDAY, '1'),
    balanceOf(EVERYDAY, '-25.00'),
    balanceIdentityHolds(EVERYDAY),
    trashEntries('1'),
  ],
};
