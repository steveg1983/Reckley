export default {
  invariant: 'UNDO-8',
  title: 'an import is a CSV, OFX or QIF file and nothing else',
  design: 'import_runs.kind CHECK (kind IN (csv, ofx, qif)), 20261204090000; the same CHECK in schema.sql version 8',
  consequence: 'an import of a kind the app cannot name would be listed with no way to say what it was',
  parity: 'match',

  sqlite: {
    action: `
      INSERT INTO import_runs (id, user_id, account_id, kind)
      VALUES ('b7500000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111',
              'a0000000-0000-0000-0000-000000000001', 'xls');`,
    expect: { outcome: 'refused', message: 'CHECK constraint failed' },
  },

  postgres: {
    action: `
      INSERT INTO public.import_runs (id, user_id, account_id, kind)
      VALUES ('b7500000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111',
              'a0000000-0000-0000-0000-000000000001', 'xls');`,
    // SQLite names the expression, Postgres the constraint. Same rule.
    expect: { outcome: 'refused', message: 'import_runs_kind_check' },
  },
};
