import { USER, EVERYDAY, balanceOf, balanceIdentityHolds, rowsInAccount } from './_shared.mjs';
import { RUN, importRun, rowsInImport } from './_trash.mjs';

export default {
  invariant: 'UNDO-8',
  title: 'an imported row names the import it came in with',
  design: 'import_transactions_atomic as restated by 20261204090000: NULLIF(r->>import_run_id, empty)::uuid on every row',
  consequence: 'a row that forgot its import could not be undone with it',
  parity: 'match',

  setup: importRun(RUN, EVERYDAY),
  command: {
    verb: 'import_transactions',
    payload: {
      user_id: USER,
      account_id: EVERYDAY,
      rows: [
        { description: 'Coffee', amount: '-4.25', type: 'expense', date: '2024-05-01', import_run_id: RUN },
        { description: 'Bus', amount: '-2.50', type: 'expense', date: '2024-05-01', import_run_id: RUN },
      ],
    },
  },

  expect: { outcome: 'ok' },
  result: { inserted: 2, skipped: 0, idempotent: false },

  state: [
    rowsInImport(RUN, '2'),
    rowsInAccount(EVERYDAY, '3'),
    balanceOf(EVERYDAY, '-31.75'),
    balanceIdentityHolds(EVERYDAY),
  ],
};
