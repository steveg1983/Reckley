import {
  USER, EVERYDAY, RAINY_DAY, OTHER_LEG, THIS_LEG, transferPair, setups, balanceOf,
  balanceIdentityHolds, storedText,
} from './_shared.mjs';
import { trashed, trashEntries } from './_trash.mjs';

// One side of a linked pair was deleted by hand; the app then re-filed the side
// left behind as ordinary income. Putting the first side back links the pair
// again and gives the other side back the transfer fields it had.
const refiled = {
  sqlite: `UPDATE transactions SET type = 'income', category = NULL, transfer_account_id = NULL, needs_review = 1
            WHERE id = '${THIS_LEG}';`,
  postgres: `UPDATE public.transactions SET type = 'income', category = NULL, transfer_account_id = NULL, needs_review = true
              WHERE id = '${THIS_LEG}';`,
};

export default {
  invariant: 'UNDO-5',
  title: 'a transfer put back is linked to its other side again, which gets back its transfer fields',
  design: 'restore_deleted_transaction 20261204090000: relink only when the counterpart exists and is unlinked; counterpart_before restores type, category, transfer account, confirmation and review',
  consequence: 'a pair put back half-linked shows one movement of money as two unrelated rows',
  parity: 'match',

  setup: setups(transferPair, trashed(OTHER_LEG), refiled),
  command: { verb: 'restore_deleted_transaction', payload: { id: OTHER_LEG, user_id: USER } },

  expect: { outcome: 'ok' },
  result: { id: OTHER_LEG, linked_transfer_id: THIS_LEG, type: 'transfer', transfer_account_id: RAINY_DAY },

  state: [
    storedText(THIS_LEG, 'linked_transfer_id', OTHER_LEG),
    storedText(THIS_LEG, 'type', 'transfer'),
    storedText(THIS_LEG, 'transfer_account_id', EVERYDAY),
    balanceOf(EVERYDAY, '-40.00'),
    balanceOf(RAINY_DAY, '15.00'),
    balanceIdentityHolds(EVERYDAY),
    balanceIdentityHolds(RAINY_DAY),
    trashEntries('0'),
  ],
};
