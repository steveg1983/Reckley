/**
 * THE TRASH AND THE IMPORT RECORD, IN THE CLOUD.
 *
 * Owner's rulings, 3 Dec 2026 (types/undo.ts has them). The rules are the
 * database's (supabase/migrations/20261204090000_trash_and_import_runs.sql):
 * a delete by hand moves the whole row into `deleted_transactions`,
 * `restore_deleted_transaction` puts one back exactly, `undo_import_run`
 * removes the chosen rows of one import into the Trash in one transaction.
 * This file only asks, and words what comes back for a person.
 *
 * The cloud engine's half. It is reached through `dataService`, never from a
 * screen: identity and the database client are cloud ideas.
 */
import { supabase } from '../api/supabaseClient';
import { readEveryPage } from '../api/everyPage';
import { transactionFromDbRow } from '../api/transactionService';
import type { Transaction } from '../../types';
import type { ImportRun, ImportRunDraft, ImportRunKind, ImportRunRow, TrashEntry } from '../../types/undo';

/** A failure already worded for a person. */
export class UndoError extends Error {
  /** The database's name for the refusal, when it gave one. */
  readonly code: string | null;

  constructor(message: string, code: string | null = null) {
    super(message);
    this.name = 'UndoError';
    this.code = code;
  }
}

const requireClient = () => {
  if (!supabase) {
    throw new UndoError('Not connected, so the Trash could not be reached.');
  }
  return supabase;
};

/** The database's named refusals, as sentences. */
const REFUSALS: ReadonlyMap<string, string> = new Map([
  ['trash_entry_not_found', 'That transaction is no longer in the Trash.'],
  [
    'restore_would_duplicate',
    'This transaction has come in again since it was deleted, so putting it back would count it twice. It was left in the Trash.'
  ],
  ['import_run_not_found', 'That import is no longer listed for this account.'],
  [
    'import_row_not_in_run',
    'One of those transactions did not come from this import, or is no longer in the ledger. Nothing was removed.'
  ],
  ['plan_required', 'This account holds no plan, so nothing can be put back or removed. Nothing has been deleted.']
]);

const failure = (error: { message?: string } | null, fallback: string): UndoError => {
  const name = (error?.message ?? '').split(':', 1)[0].trim();
  const sentence = REFUSALS.get(name);
  return sentence ? new UndoError(sentence, name) : new UndoError(fallback);
};

const text = (value: unknown): string | null => (typeof value === 'string' && value !== '' ? value : null);
const moment = (value: unknown): Date | null => {
  const raw = text(value);
  if (raw === null) return null;
  const parsed = new Date(raw);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
};
const isKind = (value: unknown): value is ImportRunKind => value === 'csv' || value === 'ofx' || value === 'qif';

const READ_TRASH_FAILED = 'The Trash could not be read. Check the connection and try again.';
const READ_IMPORTS_FAILED = 'Past imports could not be read. Check the connection and try again.';

/** Every entry in the Trash, newest first. A copy that cannot be read as a transaction is left out. */
export async function listTrash(owner: string): Promise<TrashEntry[]> {
  const client = requireClient();
  const { rows, error } = await readEveryPage((from, to) => client
    .from('deleted_transactions')
    .select('id, account_id, row_data, splits, counterpart_id, import_run_id, deleted_at')
    .eq('user_id', owner)
    .order('deleted_at', { ascending: false })
    .order('id', { ascending: true })
    .range(from, to));
  if (error) throw new UndoError(READ_TRASH_FAILED);

  return rows.flatMap(row => {
    const id = text(row.id);
    const accountId = text(row.account_id);
    const deletedAt = moment(row.deleted_at);
    const transaction = transactionFromDbRow(row.row_data);
    if (id === null || accountId === null || deletedAt === null || transaction === null) return [];
    return [{
      id,
      accountId,
      deletedAt,
      transaction,
      splitCount: Array.isArray(row.splits) ? row.splits.length : 0,
      counterpartId: text(row.counterpart_id),
      importRunId: text(row.import_run_id)
    }];
  });
}

/** Put one entry back exactly as it was. Resolves with the row as it now stands. */
export async function restoreFromTrash(owner: string, id: string): Promise<Transaction> {
  const { data, error } = await requireClient().rpc('restore_deleted_transaction', { p_id: id, p_user_id: owner });
  const restored = error ? null : transactionFromDbRow(data);
  if (error || restored === null) {
    throw failure(error, 'The transaction could not be put back. Check the connection and try again.');
  }
  return restored;
}

/** Remove entries for good: the ones named, or every one. Resolves with how many went. */
export async function emptyTrash(owner: string, ids?: readonly string[]): Promise<number> {
  if (ids !== undefined && ids.length === 0) return 0;
  const base = requireClient().from('deleted_transactions').delete({ count: 'exact' }).eq('user_id', owner);
  const { count, error } = await (ids === undefined ? base : base.in('id', [...ids]));
  if (error) throw new UndoError('The Trash could not be emptied. Check the connection and try again.');
  return count ?? 0;
}

/** Record that a file is about to be imported into an account. Resolves with the import's id. */
export async function createImportRun(owner: string, accountId: string, draft: ImportRunDraft): Promise<string> {
  const fileName = draft.fileName?.trim().slice(0, 255) ?? '';
  const { data, error } = await requireClient()
    .from('import_runs')
    .insert({ user_id: owner, account_id: accountId, kind: draft.kind, file_name: fileName === '' ? null : fileName })
    .select('id')
    .single();
  const id = text(data?.id);
  if (error || id === null) throw failure(error, 'The import could not be recorded, so nothing was imported.');
  return id;
}

/** Forget an import that brought nothing in. A failure is nothing to report: an empty entry is harmless. */
export async function discardImportRun(owner: string, runId: string): Promise<void> {
  await requireClient().from('import_runs').delete().eq('user_id', owner).eq('id', runId);
}

const tally = (rows: ReadonlyArray<Record<string, unknown>>): Map<string, number> => {
  const counts = new Map<string, number>();
  for (const row of rows) {
    const run = text(row.import_run_id);
    if (run !== null) counts.set(run, (counts.get(run) ?? 0) + 1);
  }
  return counts;
};

/** Every recorded import, newest first, with where its rows are now. */
export async function listImportRuns(owner: string): Promise<ImportRun[]> {
  const client = requireClient();
  const [runs, inLedger, inTrash] = await Promise.all([
    readEveryPage((from, to) => client
      .from('import_runs')
      .select('id, account_id, kind, file_name, created_at, undone_at')
      .eq('user_id', owner)
      .order('created_at', { ascending: false })
      .order('id', { ascending: true })
      .range(from, to)),
    readEveryPage((from, to) => client
      .from('transactions')
      .select('import_run_id')
      .eq('user_id', owner)
      .not('import_run_id', 'is', null)
      .order('id', { ascending: true })
      .range(from, to)),
    readEveryPage((from, to) => client
      .from('deleted_transactions')
      .select('import_run_id')
      .eq('user_id', owner)
      .not('import_run_id', 'is', null)
      .order('id', { ascending: true })
      .range(from, to))
  ]);
  if (runs.error || inLedger.error || inTrash.error) throw new UndoError(READ_IMPORTS_FAILED);

  const ledgerCounts = tally(inLedger.rows);
  const trashCounts = tally(inTrash.rows);
  return runs.rows.flatMap(row => {
    const id = text(row.id);
    const accountId = text(row.account_id);
    const createdAt = moment(row.created_at);
    if (id === null || accountId === null || createdAt === null || !isKind(row.kind)) return [];
    return [{
      id,
      accountId,
      kind: row.kind,
      fileName: text(row.file_name),
      createdAt,
      undoneAt: moment(row.undone_at),
      rowsInLedger: ledgerCounts.get(id) ?? 0,
      rowsInTrash: trashCounts.get(id) ?? 0
    }];
  });
}

/** The audit log is asked for this many rows' records at a time. */
const AUDIT_BATCH = 200;

/**
 * The rows one import brought in that are still in the ledger, each beside
 * the ledger's own record of how it was written.
 */
export async function listImportRunRows(owner: string, runId: string): Promise<ImportRunRow[]> {
  const client = requireClient();
  const { rows, error } = await readEveryPage((from, to) => client
    .from('transactions')
    .select('*')
    .eq('user_id', owner)
    .eq('import_run_id', runId)
    .order('date', { ascending: true })
    .order('id', { ascending: true })
    .range(from, to));
  if (error) throw new UndoError(READ_IMPORTS_FAILED);

  const current = rows.flatMap(row => transactionFromDbRow(row) ?? []);
  const asImported = new Map<string, Transaction>();
  for (let start = 0; start < current.length; start += AUDIT_BATCH) {
    const ids = current.slice(start, start + AUDIT_BATCH).map(row => row.id);
    const audit = await client
      .from('financial_audit_log')
      .select('entity_id, after_data')
      .eq('user_id', owner)
      .eq('entity', 'transaction')
      .eq('action', 'create')
      .in('entity_id', ids)
      .order('created_at', { ascending: true });
    if (audit.error) throw new UndoError(READ_IMPORTS_FAILED);
    for (const record of audit.data ?? []) {
      const id = text(record.entity_id);
      const written = transactionFromDbRow(record.after_data);
      // The first 'create' is the import. A row put back from the Trash has a
      // later one, which is not how it arrived.
      if (id !== null && written !== null && !asImported.has(id)) asImported.set(id, written);
    }
  }
  return current.map(transaction => ({ transaction, asImported: asImported.get(transaction.id) ?? null }));
}

/** Remove the chosen rows of one import into the Trash. Resolves with how many went. */
export async function undoImportRun(owner: string, runId: string, ids: readonly string[]): Promise<number> {
  const { data, error } = await requireClient().rpc('undo_import_run', {
    p_run_id: runId,
    p_user_id: owner,
    p_ids: [...ids]
  });
  if (error || typeof data !== 'number') {
    throw failure(error, 'The import could not be undone. Nothing was removed.');
  }
  return data;
}
