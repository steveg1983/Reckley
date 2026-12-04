import { USER, EVERYDAY, CORNER_SHOP, setups, balanceOf, rowExists } from './_shared.mjs';
import {
  RUN, ROW_ONE, THREE_ROWS, importRun, importedRows, importUndone, rowsInImport, trashEntries,
} from './_trash.mjs';

export default {
  invariant: 'UNDO-7',
  title: 'undoing an import with a row that did not come from it is refused by name, and nothing changes',
  design: 'undo_import_run 20261204090000: every chosen id must be a transaction of this import, checked before the first delete',
  consequence: 'an undo that took a typed row with it would delete money the file never brought in',
  parity: 'match',

  setup: setups(importRun(RUN, EVERYDAY), importedRows(RUN, EVERYDAY, THREE_ROWS)),
  command: { verb: 'undo_import_run', payload: { user_id: USER, run_id: RUN, ids: [ROW_ONE, CORNER_SHOP] } },

  expect: { outcome: 'refused', error: 'import_row_not_in_run' },

  state: [
    rowsInImport(RUN, '3'),
    rowExists(CORNER_SHOP, '1'),
    trashEntries('0'),
    importUndone(RUN, 'no'),
    balanceOf(EVERYDAY, '-34.00'),
  ],
};
