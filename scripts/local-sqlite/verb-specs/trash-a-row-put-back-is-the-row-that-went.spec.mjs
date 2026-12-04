import {
  USER, EVERYDAY, CORNER_SHOP, enriched, setups, balanceOf, balanceIdentityHolds, rowExists,
  storedText, storedFlag, auditRowsForCreate,
} from './_shared.mjs';
import { trashed, trashEntries } from './_trash.mjs';

// The row was enriched (category id, notes, merchant, transfer account,
// cleared, recurring, a guessed category, metadata and two tags) and then
// deleted by hand. Putting it back gives every one of those back, under its
// own id, with the balance; the answer is compared field by field.
export default {
  invariant: 'UNDO-3',
  title: 'a row put back from the Trash is the row that went, every column, and the balance with it',
  design: 'restore_deleted_transaction 20261204090000: jsonb_populate_record of the kept row, balance + amount, audit create, entry deleted',
  consequence: 'a restore that dropped a column would put back a different transaction than the person deleted',
  parity: 'match',

  setup: setups(enriched, trashed(CORNER_SHOP)),
  command: { verb: 'restore_deleted_transaction', payload: { id: CORNER_SHOP, user_id: USER } },

  expect: { outcome: 'ok' },
  result: {
    id: CORNER_SHOP, amount: '-25.00', description: 'Corner shop', notes: 'a note',
    merchant_name: 'a merchant', is_cleared: true, is_recurring: true, category_confirmed: false,
    tags: ['one', 'two'], metadata: { k: 1 },
  },

  state: [
    rowExists(CORNER_SHOP, '1'),
    balanceOf(EVERYDAY, '-25.00'),
    balanceIdentityHolds(EVERYDAY),
    storedText(CORNER_SHOP, 'notes', 'a note'),
    storedFlag(CORNER_SHOP, 'is_cleared', 'yes'),
    auditRowsForCreate(CORNER_SHOP, '1'),
    trashEntries('0'),
  ],
};
