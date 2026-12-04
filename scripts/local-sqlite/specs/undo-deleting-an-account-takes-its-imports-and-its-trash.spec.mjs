// What goes with what (20261204090000): an account deleted takes its imports
// and its Trash entries, as it takes its transactions.
export default {
  invariant: 'UNDO-6',
  title: 'deleting an account takes its imports and its Trash entries with it',
  design: 'import_runs_account_id_user_fkey and deleted_transactions_account_id_user_fkey, both ON DELETE CASCADE, 20261204090000; the same keys in schema.sql version 8',
  consequence: 'a Trash entry outliving its account could be put back into nothing; an import outliving it would be listed against an account nobody has',
  parity: 'match',

  sqlite: {
    action: `
      INSERT INTO import_runs (id, user_id, account_id, kind)
      VALUES ('b7500000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111',
              'a0000000-0000-0000-0000-000000000001', 'ofx');
      INSERT INTO deleted_transactions (id, user_id, account_id, row_data)
      VALUES ('70000000-0000-0000-0000-0000000000e1', '11111111-1111-1111-1111-111111111111',
              'a0000000-0000-0000-0000-000000000001', '{"description":"Gone"}');
      DELETE FROM accounts WHERE id = 'a0000000-0000-0000-0000-000000000001';`,
    expect: { outcome: 'accepted' },
  },

  postgres: {
    action: `
      INSERT INTO public.import_runs (id, user_id, account_id, kind)
      VALUES ('b7500000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111',
              'a0000000-0000-0000-0000-000000000001', 'ofx');
      INSERT INTO public.deleted_transactions (id, user_id, account_id, row_data)
      VALUES ('70000000-0000-0000-0000-0000000000e1', '11111111-1111-1111-1111-111111111111',
              'a0000000-0000-0000-0000-000000000001', '{"description":"Gone"}');
      DELETE FROM public.accounts WHERE id = 'a0000000-0000-0000-0000-000000000001';`,
    expect: { outcome: 'accepted' },
  },

  verify: [
    {
      name: 'imports_left_behind',
      sqlite: `SELECT COUNT(*) FROM import_runs`,
      postgres: `SELECT COUNT(*) FROM public.import_runs WHERE user_id = '11111111-1111-1111-1111-111111111111'`,
      expect: '0',
    },
    {
      name: 'trash_entries_left_behind',
      sqlite: `SELECT COUNT(*) FROM deleted_transactions`,
      postgres: `SELECT COUNT(*) FROM public.deleted_transactions WHERE user_id = '11111111-1111-1111-1111-111111111111'`,
      expect: '0',
    },
  ],
};
