import {
  USER, EVERYDAY, RAINY_DAY, OTHER_LEG, THIS_LEG, transferPair, setups, balanceOf,
  balanceIdentityHolds, storedText, storedFlag,
} from './_shared.mjs';
import { trashed, trashEntries } from './_trash.mjs';

// Both sides of a pair deleted by hand, the second after the app had re-filed
// it as ordinary income; then the first side put back alone (an unlinked
// transfer). Putting the second side back links the pair again and makes it a
// transfer again, through its entry's own_before (20261204090000).
//
// The first side's put-back is part of the setup. Postgres asks the real
// function; SQLite's setup cannot reach the Rust verb, so it writes the row
// back as the fixture made it and clears its entry, which is what the verb
// does for a row whose other side is gone (proved in crates/wealth-core/tests/trash.rs).
const refiled = {
  sqlite: `UPDATE transactions SET type = 'income', category = NULL, transfer_account_id = NULL, needs_review = 1
            WHERE id = '${THIS_LEG}';`,
  postgres: `UPDATE public.transactions SET type = 'income', category = NULL, transfer_account_id = NULL, needs_review = true
              WHERE id = '${THIS_LEG}';`,
};
const firstSidePutBackAlone = {
  sqlite: `INSERT INTO transactions (id, user_id, account_id, description, amount_minor, type, date, transfer_account_id)
           VALUES ('${OTHER_LEG}', '${USER}', '${EVERYDAY}', 'To savings', -1500, 'transfer', '2024-04-01', '${RAINY_DAY}');
           UPDATE accounts SET balance_minor = balance_minor - 1500 WHERE id = '${EVERYDAY}';
           DELETE FROM deleted_transactions WHERE id = '${OTHER_LEG}';`,
  postgres: `SELECT public.restore_deleted_transaction('${OTHER_LEG}'::uuid, '${USER}'::uuid) IS NOT NULL AS put_back;`,
};

export default {
  invariant: 'UNDO-5',
  title: 'a transfer deleted on both sides comes back whole: the first side alone, then the second',
  design: 'delete_transaction_atomic and restore_deleted_transaction 20261204090000: the second entry names the first side and keeps own_before; relinked, the row takes own_before back',
  consequence: 'a pair deleted whole and put back would be two unrelated rows, one of them income that was really a transfer',
  parity: 'match',

  setup: setups(transferPair, trashed(OTHER_LEG), refiled, trashed(THIS_LEG), firstSidePutBackAlone),
  command: { verb: 'restore_deleted_transaction', payload: { id: THIS_LEG, user_id: USER } },

  expect: { outcome: 'ok' },
  result: { id: THIS_LEG, linked_transfer_id: OTHER_LEG, type: 'transfer', transfer_account_id: EVERYDAY, needs_review: false },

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
