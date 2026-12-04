import { USER, EVERYDAY, secondUser, STRANGER, SOMEONE_ELSES_ACCOUNT, setups, balanceOf } from './_shared.mjs';
import { RUN, trashEntries } from './_trash.mjs';

// The import exists, but it is another login's.
const theirRun = {
  sqlite: `INSERT INTO import_runs (id, user_id, account_id, kind)
           VALUES ('${RUN}', '${STRANGER}', '${SOMEONE_ELSES_ACCOUNT}', 'ofx');`,
  postgres: `INSERT INTO public.import_runs (id, user_id, account_id, kind)
             VALUES ('${RUN}', '${STRANGER}', '${SOMEONE_ELSES_ACCOUNT}', 'ofx');`,
};

export default {
  invariant: 'UNDO-7',
  title: "undoing another login's import is refused by name",
  design: 'undo_import_run 20261204090000: IF NOT EXISTS the run for this user THEN RAISE import_run_not_found',
  consequence: "an undo that reached another login's import would mark it undone and stop their file landing",
  parity: 'match',

  setup: setups(secondUser, theirRun),
  command: { verb: 'undo_import_run', payload: { user_id: USER, run_id: RUN, ids: [] } },

  expect: { outcome: 'refused', error: 'import_run_not_found' },

  state: [
    trashEntries('0'),
    balanceOf(EVERYDAY, '-25.00'),
    {
      name: 'their_import_is_not_marked_undone',
      sqlite: `SELECT CASE WHEN undone_at IS NULL THEN 'open' ELSE 'undone' END FROM import_runs WHERE id = '${RUN}'`,
      postgres: `SELECT CASE WHEN undone_at IS NULL THEN 'open' ELSE 'undone' END FROM public.import_runs WHERE id = '${RUN}'`,
      expect: 'open',
    },
  ],
};
