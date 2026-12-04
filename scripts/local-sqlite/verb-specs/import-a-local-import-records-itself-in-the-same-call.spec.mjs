import { USER, EVERYDAY, balanceOf, balanceIdentityHolds, rowsInAccount } from './_shared.mjs';
import { RUN, rowsInImport } from './_trash.mjs';

// The local import verb takes a `run` and records the import in the same
// transaction as its rows. The cloud has no such argument: its importer
// (api/data/import-transactions, server-only) inserts the `import_runs` row
// over PostgREST first and names it on every row. The harness hands the cloud
// RPC only `rows`, so there the rows land naming no import and no run exists.
export default {
  invariant: 'UNDO-8',
  title: 'a local import records itself in the same call; the cloud RPC has no such argument',
  design: 'import_transactions (local) `run`, against import_transactions_atomic 20261204090000, which reads import_run_id per row only',
  consequence: 'none for money: the rows and the balance agree on both engines; only where the import is recorded differs',
  parity: 'divergent',
  reason: 'DECLARED. The cloud records an import with a separate insert made by its server-only importer before the rows are sent; the desktop has no server, so its one verb records the import and its rows in one transaction. The rows, the balance and the answer match; the run and the rows naming it exist only on SQLite.',

  command: {
    verb: 'import_transactions',
    payload: {
      user_id: USER,
      account_id: EVERYDAY,
      run: { id: RUN, kind: 'csv', file_name: 'november.csv' },
      rows: [
        { description: 'Coffee', amount: '-4.25', type: 'expense', date: '2024-05-01' },
        { description: 'Bus', amount: '-2.50', type: 'expense', date: '2024-05-01' },
      ],
    },
  },

  expect: { outcome: 'ok' },
  result: { inserted: 2, skipped: 0, idempotent: false },

  state: [
    rowsInImport(RUN, { sqlite: '2', postgres: '0' }),
    rowsInAccount(EVERYDAY, '3'),
    balanceOf(EVERYDAY, '-31.75'),
    balanceIdentityHolds(EVERYDAY),
  ],
};
