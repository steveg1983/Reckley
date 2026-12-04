import { USER, EVERYDAY, CORNER_SHOP, setups, balanceOf, rowExists } from './_shared.mjs';
import { trashed, trashEntries } from './_trash.mjs';

const OTHER = '70000000-0000-0000-0000-0000000000d3';
const another = {
  sqlite: `INSERT INTO deleted_transactions (id, user_id, account_id, row_data)
           VALUES ('${OTHER}', '${USER}', '${EVERYDAY}', '{"description":"Another"}');`,
  postgres: `INSERT INTO public.deleted_transactions (id, user_id, account_id, row_data)
             VALUES ('${OTHER}', '${USER}', '${EVERYDAY}', '{"description":"Another"}');`,
};

// Emptying is a delete of the person's own entries in the cloud (PostgREST);
// here it is a verb. One named entry goes for good; the ledger is untouched.
export default {
  invariant: 'UNDO-6',
  title: 'emptying one Trash entry removes it for good and leaves the others and the ledger alone',
  design: 'DELETE FROM deleted_transactions WHERE user_id = me AND id IN (…), the owner policy of 20261204090000',
  consequence: 'emptying more than was asked would lose rows the person meant to keep the chance of',
  parity: 'match',

  setup: setups(trashed(CORNER_SHOP), another),
  command: { verb: 'empty_trash', payload: { user_id: USER, ids: [CORNER_SHOP] } },

  expect: { outcome: 'ok' },
  result: { removed: 1 },

  state: [
    trashEntries('0', `id = '${CORNER_SHOP}'`),
    trashEntries('1', `id = '${OTHER}'`),
    rowExists(CORNER_SHOP, '0'),
    balanceOf(EVERYDAY, '0.00'),
  ],
};
