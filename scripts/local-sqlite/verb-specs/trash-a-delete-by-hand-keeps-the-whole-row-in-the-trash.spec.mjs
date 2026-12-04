import {
  USER, EVERYDAY, CORNER_SHOP, balanceOf, balanceIdentityHolds, rowExists, auditRowsForDelete,
} from './_shared.mjs';
import { trashEntries, trashedText } from './_trash.mjs';

// The delete verb's request and answer are what they were; what is new is
// that the row it removes waits in the Trash, whole, first
// (20261204090000: "a transaction deleted by hand goes to a Trash for thirty
// days"). The balance and the audit row are exactly the delete's own.
export default {
  invariant: 'UNDO-1',
  title: 'a delete by hand keeps the whole row in the Trash, and still moves the balance and audits it',
  design: 'delete_transaction_atomic as restated by 20261204090000: INSERT INTO deleted_transactions, then the 20260610150000 body unchanged',
  consequence: 'a delete with no Trash entry cannot be put back; one that skipped the balance would break B-1',
  parity: 'match',

  command: { verb: 'delete_transaction', payload: { id: CORNER_SHOP, user_id: USER } },

  expect: { outcome: 'ok' },
  result: { id: CORNER_SHOP, amount: '-25.00', description: 'Corner shop' },

  state: [
    rowExists(CORNER_SHOP, '0'),
    balanceOf(EVERYDAY, '0.00'),
    balanceIdentityHolds(EVERYDAY),
    auditRowsForDelete(CORNER_SHOP, '1'),
    trashEntries('1'),
    trashedText(CORNER_SHOP, 'description', 'description', 'Corner shop'),
    trashedText(CORNER_SHOP, 'date', 'date', '2024-03-01'),
    {
      name: 'the_entry_is_in_the_account_and_names_no_import',
      sqlite: `SELECT account_id || '|' || COALESCE(import_run_id, '-') || '|' || COALESCE(counterpart_id, '-')
                 FROM deleted_transactions WHERE id = '${CORNER_SHOP}'`,
      postgres: `SELECT account_id::text || '|' || COALESCE(import_run_id::text, '-') || '|' || COALESCE(counterpart_id::text, '-')
                   FROM public.deleted_transactions WHERE id = '${CORNER_SHOP}'`,
      expect: `${EVERYDAY}|-|-`,
    },
  ],
};
