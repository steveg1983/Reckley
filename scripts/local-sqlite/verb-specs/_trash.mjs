// Setups for the Trash and undo-an-import specs (20261204090000).
//
// A restore spec needs a row ALREADY in the Trash before its one command runs.
// On Postgres the setup asks the real function (`delete_transaction_atomic`).
// On SQLite a setup is plain SQL through node:sqlite and cannot reach the Rust
// verb, so it writes the entry in the shape `crate::verbs::trash` writes:
// every stored column by name, `tags` as an array, the split lines whole and
// in order, and the other side of a linked transfer as it stood. The column
// lists are read off schema.sql itself, never written down here, so a column
// added tomorrow is kept by this setup exactly as the verb keeps it.
//
// That is a second writer of one format, which is the thing to be wary of. It
// is safe for the reason the merge_categories oracle gives: a disagreement is
// LOUD. If this and the verb ever wrote different shapes, the restore specs
// would put back a different row on SQLite than on Postgres and report it.
//
// All data is invented. This repo is public.

import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { USER } from './_shared.mjs';

const SCHEMA = readFileSync(new URL('../schema.sql', import.meta.url), 'utf8');

function storedColumns(table) {
  const db = new DatabaseSync(':memory:');
  try {
    db.exec(SCHEMA);
    return db.prepare(`SELECT name FROM pragma_table_info('${table}')`).all().map((row) => row.name);
  } finally {
    db.close();
  }
}

const pairs = (alias, columns) => columns.map((column) => `'${column}', ${alias}."${column}"`).join(', ');
const ROW_PAIRS = pairs('t', storedColumns('transactions'));
const SPLIT_PAIRS = pairs('s', storedColumns('transaction_splits'));

/**
 * Put one of USER's rows in the Trash, as a delete by hand would, including
 * the second side of a pair deleted whole: with no link of its own, it names
 * the newest entry that named it, and keeps that entry's counterpart_before
 * as its own_before (20261204090000).
 */
export function trashed(id) {
  const firstSide = (column) => `(SELECT d.${column} FROM deleted_transactions d
                                   WHERE d.user_id = t.user_id AND d.counterpart_id = t.id
                                   ORDER BY d.deleted_at DESC, d.id DESC LIMIT 1)`;
  return {
    sqlite: `
      INSERT INTO deleted_transactions (id, user_id, account_id, row_data, splits, counterpart_id, counterpart_before, own_before)
      SELECT t.id, t.user_id, t.account_id,
             json_insert(json_object(${ROW_PAIRS}), '$.tags',
               json((SELECT json_group_array(tag) FROM (SELECT tag FROM transaction_tags
                                                        WHERE transaction_id = t.id ORDER BY tag)))),
             (SELECT json_group_array(json(o)) FROM (SELECT json_object(${SPLIT_PAIRS}) AS o
                                                       FROM transaction_splits s WHERE s.transaction_id = t.id
                                                      ORDER BY s.sort_order, s.created_at, s.id)),
             COALESCE(t.linked_transfer_id, ${firstSide('id')}),
             (SELECT json_object('type', c.type, 'category', c.category,
                                 'transfer_account_id', c.transfer_account_id,
                                 'category_confirmed', c.category_confirmed,
                                 'needs_review', c.needs_review)
                FROM transactions c WHERE c.id = t.linked_transfer_id AND c.user_id = t.user_id),
             CASE WHEN t.linked_transfer_id IS NULL THEN ${firstSide('counterpart_before')} END
        FROM transactions t WHERE t.id = '${id}';
      UPDATE accounts SET balance_minor = balance_minor - (SELECT amount_minor FROM transactions WHERE id = '${id}')
       WHERE id = (SELECT account_id FROM transactions WHERE id = '${id}');
      DELETE FROM transactions WHERE id = '${id}';`,
    postgres: `
      SELECT public.delete_transaction_atomic('${id}'::uuid, '${USER}'::uuid) IS NOT NULL AS trashed;`,
  };
}

/** A recorded import into one of USER's accounts, optionally already undone. */
export function importRun(id, accountId, { kind = 'csv', fileName = 'statement.csv', undone = false } = {}) {
  const file = fileName === null ? 'NULL' : `'${fileName}'`;
  return {
    sqlite: `
      INSERT INTO import_runs (id, user_id, account_id, kind, file_name, undone_at)
      VALUES ('${id}', '${USER}', '${accountId}', '${kind}', ${file},
              ${undone ? "strftime('%Y-%m-%dT%H:%M:%fZ','now')" : 'NULL'});`,
    postgres: `
      INSERT INTO public.import_runs (id, user_id, account_id, kind, file_name, undone_at)
      VALUES ('${id}', '${USER}', '${accountId}', '${kind}', ${file}, ${undone ? 'now()' : 'NULL'});`,
  };
}

/**
 * Rows an import brought in, written directly and named with their import,
 * the balance moved by their sum so B-1 holds. `rows` is [{id, description,
 * minor}] with `minor` in pennies.
 */
export function importedRows(runId, accountId, rows) {
  const total = rows.reduce((sum, row) => sum + row.minor, 0);
  const decimal = (minor) => `${minor < 0 ? '-' : ''}${Math.trunc(Math.abs(minor) / 100)}.${String(Math.abs(minor) % 100).padStart(2, '0')}`;
  return {
    sqlite: `
      INSERT INTO transactions (id, user_id, account_id, description, amount_minor, type, date,
                                needs_review, import_source, import_source_id, import_run_id) VALUES
      ${rows.map((row, at) => `('${row.id}', '${USER}', '${accountId}', '${row.description}', ${row.minor},
          'expense', '2024-05-01', 1, 'file-import', 'post:${runId.slice(-4)}:${at}', '${runId}')`).join(',\n')};
      UPDATE accounts SET balance_minor = balance_minor + ${total} WHERE id = '${accountId}';`,
    postgres: `
      INSERT INTO public.transactions (id, user_id, account_id, description, amount, type, date,
                                       needs_review, import_source, import_source_id, import_run_id) VALUES
      ${rows.map((row, at) => `('${row.id}', '${USER}', '${accountId}', '${row.description}', ${decimal(row.minor)},
          'expense', '2024-05-01', true, 'file-import', 'post:${runId.slice(-4)}:${at}', '${runId}')`).join(',\n')};
      UPDATE public.accounts SET balance = balance + ${decimal(total)} WHERE id = '${accountId}';`,
  };
}

/** How many Trash entries there are, all logins. */
export function trashEntries(expect, where = 'TRUE') {
  return {
    name: `trash_entries_${where === 'TRUE' ? 'all' : where.replace(/[^a-z0-9]+/gi, '_').slice(0, 40)}`,
    sqlite: `SELECT COUNT(*) FROM deleted_transactions WHERE ${where}`,
    postgres: `SELECT COUNT(*) FROM public.deleted_transactions WHERE ${where}`,
    expect,
  };
}

/** One stored column of a Trash entry's row, as text, under its cloud name. */
export function trashedText(id, cloudKey, localKey, expect) {
  return {
    name: `trashed_${cloudKey}_${id.slice(-4)}`,
    sqlite: `SELECT COALESCE((SELECT json_extract(row_data, '$.${localKey}') FROM deleted_transactions
                                WHERE id = '${id}'), 'ABSENT')`,
    postgres: `SELECT COALESCE((SELECT row_data->>'${cloudKey}' FROM public.deleted_transactions
                                  WHERE id = '${id}'), 'ABSENT')`,
    expect,
  };
}

/** Whether an import is marked undone. */
export function importUndone(id, expect) {
  return {
    name: `import_undone_${id.slice(-4)}`,
    sqlite: `SELECT COALESCE((SELECT CASE WHEN undone_at IS NULL THEN 'no' ELSE 'yes' END
                                FROM import_runs WHERE id = '${id}'), 'ABSENT')`,
    postgres: `SELECT COALESCE((SELECT CASE WHEN undone_at IS NULL THEN 'no' ELSE 'yes' END
                                  FROM public.import_runs WHERE id = '${id}'), 'ABSENT')`,
    expect,
  };
}

/** How many ledger rows name this import. */
export function rowsInImport(id, expect) {
  return {
    name: `rows_in_import_${id.slice(-4)}`,
    sqlite: `SELECT COUNT(*) FROM transactions WHERE import_run_id = '${id}'`,
    postgres: `SELECT COUNT(*) FROM public.transactions WHERE import_run_id = '${id}'`,
    expect,
  };
}

export const RUN = 'b7500000-0000-0000-0000-000000000001';
export const ROW_ONE = '70000000-0000-0000-0000-0000000000b1';
export const ROW_TWO = '70000000-0000-0000-0000-0000000000b2';
export const ROW_THREE = '70000000-0000-0000-0000-0000000000b3';
export const THREE_ROWS = [
  { id: ROW_ONE, description: 'Row one', minor: -200 },
  { id: ROW_TWO, description: 'Row two', minor: -300 },
  { id: ROW_THREE, description: 'Row three', minor: -400 },
];
