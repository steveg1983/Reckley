import { USER, EVERYDAY, setups, balanceOf, balanceIdentityHolds, auditRowsInTotal } from './_shared.mjs';
import {
  RUN, ROW_ONE, ROW_TWO, THREE_ROWS, importRun, importedRows, importUndone, rowsInImport, trashEntries,
} from './_trash.mjs';

// Three rows came in with one file (written in the setup, -34.00 in all with
// the fixture's -25.00); the person chooses two of them, one named twice.
export default {
  invariant: 'UNDO-7',
  title: 'undoing an import removes the chosen rows into the Trash, marked with the import, and marks it undone',
  design: 'undo_import_run 20261204090000: delete_transaction_atomic per chosen row, then deleted_transactions.import_run_id and import_runs.undone_at, one transaction',
  consequence: 'an undo that deleted for good could not itself be undone; one that missed the mark could not say which import a row came from',
  parity: 'match',

  setup: setups(importRun(RUN, EVERYDAY), importedRows(RUN, EVERYDAY, THREE_ROWS)),
  command: { verb: 'undo_import_run', payload: { user_id: USER, run_id: RUN, ids: [ROW_ONE, ROW_TWO, ROW_ONE] } },

  expect: { outcome: 'ok' },
  result: { removed: 2 },

  state: [
    rowsInImport(RUN, '1'),
    trashEntries('2', `import_run_id = '${RUN}'`),
    importUndone(RUN, 'yes'),
    balanceOf(EVERYDAY, '-29.00'),
    balanceIdentityHolds(EVERYDAY),
    auditRowsInTotal('2'),
  ],
};
