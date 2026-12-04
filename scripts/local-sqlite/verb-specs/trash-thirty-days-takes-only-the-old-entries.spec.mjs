import { USER, EVERYDAY } from './_shared.mjs';
import { trashEntries } from './_trash.mjs';

const OLD = '70000000-0000-0000-0000-0000000000d1';
const FRESH = '70000000-0000-0000-0000-0000000000d2';

// Two entries written straight into the Trash: one 31 days old, one 29.
const aged = {
  sqlite: `INSERT INTO deleted_transactions (id, user_id, account_id, row_data, deleted_at) VALUES
             ('${OLD}', '${USER}', '${EVERYDAY}', '{"description":"Old"}', strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-31 days')),
             ('${FRESH}', '${USER}', '${EVERYDAY}', '{"description":"Fresh"}', strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-29 days'));`,
  postgres: `INSERT INTO public.deleted_transactions (id, user_id, account_id, row_data, deleted_at) VALUES
               ('${OLD}', '${USER}', '${EVERYDAY}', '{"description":"Old"}', now() - interval '31 days'),
               ('${FRESH}', '${USER}', '${EVERYDAY}', '{"description":"Fresh"}', now() - interval '29 days');`,
};

export default {
  invariant: 'UNDO-6',
  title: 'the thirty-day purge takes an entry 31 days old and keeps one 29 days old',
  design: 'purge_expired_trash 20261204090000: DELETE WHERE deleted_at < now() - interval 30 days',
  consequence: 'a purge on the wrong side of the boundary either loses a row early or keeps one forever',
  parity: 'match',

  setup: aged,
  command: { verb: 'purge_expired_trash', payload: {} },

  expect: { outcome: 'ok' },
  result: { removed: 1 },

  state: [
    trashEntries('0', `id = '${OLD}'`),
    trashEntries('1', `id = '${FRESH}'`),
  ],
};
