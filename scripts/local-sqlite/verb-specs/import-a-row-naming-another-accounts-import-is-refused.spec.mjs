import { USER, EVERYDAY, RAINY_DAY, balanceOf, rowsInAccount } from './_shared.mjs';
import { RUN, importRun, rowsInImport } from './_trash.mjs';

export default {
  invariant: 'UNDO-8',
  title: "a row naming another account's import is refused, and nothing lands",
  design: "import_transactions_atomic as restated by 20261204090000: the run must be this login's, into this account, and not undone",
  consequence: 'an import split across two accounts could not be undone as the one file it was',
  parity: 'match',

  setup: importRun(RUN, RAINY_DAY),
  command: {
    verb: 'import_transactions',
    payload: {
      user_id: USER,
      account_id: EVERYDAY,
      rows: [{ description: 'Wrong account', amount: '-1.00', type: 'expense', date: '2024-05-02', import_run_id: RUN }],
    },
  },

  expect: { outcome: 'refused', error: 'import_run_not_found' },

  state: [rowsInImport(RUN, '0'), rowsInAccount(EVERYDAY, '1'), balanceOf(EVERYDAY, '-25.00')],
};
