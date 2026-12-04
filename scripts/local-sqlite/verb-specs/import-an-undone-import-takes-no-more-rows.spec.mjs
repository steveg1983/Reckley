import { USER, EVERYDAY, balanceOf, rowsInAccount } from './_shared.mjs';
import { RUN, importRun, rowsInImport } from './_trash.mjs';

export default {
  invariant: 'UNDO-8',
  title: 'an import that has been undone takes no more rows, and the whole chunk is refused',
  design: 'import_transactions_atomic as restated by 20261204090000: import_run_not_found when a row names an undone import',
  consequence: 'rows landing in an undone import would be hidden from the undo the person already made',
  parity: 'match',

  setup: importRun(RUN, EVERYDAY, { undone: true }),
  command: {
    verb: 'import_transactions',
    payload: {
      user_id: USER,
      account_id: EVERYDAY,
      rows: [{ description: 'Late', amount: '-1.00', type: 'expense', date: '2024-05-02', import_run_id: RUN }],
    },
  },

  expect: { outcome: 'refused', error: 'import_run_not_found' },

  state: [rowsInImport(RUN, '0'), rowsInAccount(EVERYDAY, '1'), balanceOf(EVERYDAY, '-25.00')],
};
