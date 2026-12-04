import { USER, EVERYDAY, CORNER_SHOP, balanceOf, rowExists } from './_shared.mjs';

export default {
  invariant: 'UNDO-3',
  title: 'putting back a row that is not in the Trash is refused by name, and nothing changes',
  design: 'restore_deleted_transaction 20261204090000: IF NOT FOUND THEN RAISE trash_entry_not_found',
  consequence: 'a restore that invented a row would add money nobody deleted',
  parity: 'match',

  command: { verb: 'restore_deleted_transaction', payload: { id: CORNER_SHOP, user_id: USER } },

  expect: { outcome: 'refused', error: 'trash_entry_not_found' },

  state: [
    rowExists(CORNER_SHOP, '1'),
    balanceOf(EVERYDAY, '-25.00'),
  ],
};
