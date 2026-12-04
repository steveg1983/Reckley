// An import's own row deleted: its transactions stay, and simply name no
// import (`ON DELETE SET NULL (import_run_id)` in the cloud; a plain key with
// ON DELETE SET NULL here, the composite pairing being held by the verb).
export default {
  invariant: 'UNDO-8',
  title: 'deleting an import keeps its transactions, which then name no import',
  design: 'transactions_import_run_id_user_fkey ON DELETE SET NULL (import_run_id), 20261204090000; schema.sql version 8 transactions.import_run_id',
  consequence: 'a cascade here would delete money because a record of where it came from went',
  parity: 'match',

  sqlite: {
    action: `
      INSERT INTO import_runs (id, user_id, account_id, kind)
      VALUES ('b7500000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111',
              'a0000000-0000-0000-0000-000000000001', 'csv');
      UPDATE transactions SET import_run_id = 'b7500000-0000-0000-0000-000000000001'
       WHERE id = '70000000-0000-0000-0000-000000000001';
      DELETE FROM import_runs WHERE id = 'b7500000-0000-0000-0000-000000000001';`,
    expect: { outcome: 'accepted' },
  },

  postgres: {
    action: `
      INSERT INTO public.import_runs (id, user_id, account_id, kind)
      VALUES ('b7500000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111',
              'a0000000-0000-0000-0000-000000000001', 'csv');
      UPDATE public.transactions SET import_run_id = 'b7500000-0000-0000-0000-000000000001'
       WHERE id = '70000000-0000-0000-0000-000000000001';
      DELETE FROM public.import_runs WHERE id = 'b7500000-0000-0000-0000-000000000001';`,
    expect: { outcome: 'accepted' },
  },

  verify: [
    {
      name: 'the_row_is_still_there_naming_no_import',
      sqlite: `SELECT COUNT(*) FROM transactions
                WHERE id = '70000000-0000-0000-0000-000000000001' AND import_run_id IS NULL`,
      postgres: `SELECT COUNT(*) FROM public.transactions
                  WHERE id = '70000000-0000-0000-0000-000000000001' AND import_run_id IS NULL`,
      expect: '1',
    },
  ],
};
