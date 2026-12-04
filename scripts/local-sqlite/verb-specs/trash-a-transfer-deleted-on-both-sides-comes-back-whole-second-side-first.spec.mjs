import {
  USER, EVERYDAY, RAINY_DAY, OTHER_LEG, THIS_LEG, transferPair, setups, balanceOf,
  balanceIdentityHolds, storedText, storedFlag,
} from './_shared.mjs';
import { trashed, trashEntries } from './_trash.mjs';

// The other order. Both sides deleted by hand, the second after the app had
// re-filed it as ordinary income; the second side put back alone comes back
// exactly as its kept row says (income, own_before ignored). Putting the
// first side back links the pair again and gives the second side back its
// transfer fields through the first entry's counterpart_before.
//
// As in the first-side-first spec, the setup's put-back is the real function
// on Postgres and the row written back as it was kept on SQLite.
const refiled = {
  sqlite: `UPDATE transactions SET type = 'income', category = NULL, transfer_account_id = NULL, needs_review = 1
            WHERE id = '${THIS_LEG}';`,
  postgres: `UPDATE public.transactions SET type = 'income', category = NULL, transfer_account_id = NULL, needs_review = true
              WHERE id = '${THIS_LEG}';`,
};
const secondSidePutBackAlone = {
  sqlite: `INSERT INTO transactions (id, user_id, account_id, description, amount_minor, type, date, needs_review)
           VALUES ('${THIS_LEG}', '${USER}', '${RAINY_DAY}', 'From everyday', 1500, 'income', '2024-04-01', 1);
           UPDATE accounts SET balance_minor = balance_minor + 1500 WHERE id = '${RAINY_DAY}';
           DELETE FROM deleted_transactions WHERE id = '${THIS_LEG}';`,
  postgres: `SELECT public.restore_deleted_transaction('${THIS_LEG}'::uuid, '${USER}'::uuid) IS NOT NULL AS put_back;`,
};

export default {
  invariant: 'UNDO-5',
  title: 'a transfer deleted on both sides comes back whole: the second side alone, then the first',
  design: 'restore_deleted_transaction 20261204090000: alone, own_before is ignored; the first side relinks and its counterpart_before restores the other side',
  consequence: 'a pair deleted whole and put back would be two unrelated rows, one of them income that was really a transfer',
  parity: 'match',

  setup: setups(transferPair, trashed(OTHER_LEG), refiled, trashed(THIS_LEG), secondSidePutBackAlone),
  command: { verb: 'restore_deleted_transaction', payload: { id: OTHER_LEG, user_id: USER } },

  expect: { outcome: 'ok' },
  result: { id: OTHER_LEG, linked_transfer_id: THIS_LEG, type: 'transfer', transfer_account_id: RAINY_DAY },

  state: [
    storedText(OTHER_LEG, 'linked_transfer_id', THIS_LEG),
    storedText(THIS_LEG, 'linked_transfer_id', OTHER_LEG),
    storedText(THIS_LEG, 'type', 'transfer'),
    storedText(THIS_LEG, 'transfer_account_id', EVERYDAY),
    storedFlag(THIS_LEG, 'needs_review', 'no'),
    balanceOf(EVERYDAY, '-40.00'),
    balanceOf(RAINY_DAY, '15.00'),
    balanceIdentityHolds(EVERYDAY),
    balanceIdentityHolds(RAINY_DAY),
    trashEntries('0'),
  ],
};
