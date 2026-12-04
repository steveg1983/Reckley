/**
 * THE TRASH AND THE IMPORT RECORD, IN THE BROWSER'S OWN STORE.
 *
 * Owner's rulings, 3 Dec 2026 (types/undo.ts has them). This is the engine
 * the public demo runs on, where the ledger is a handful of collections in
 * memory and there is no database to hold a rule. So the rules the cloud
 * keeps in SQL (supabase/migrations/20261204090000_trash_and_import_runs.sql)
 * are written out here, to the same answers:
 *
 *   * a delete by hand keeps the whole row and its split lines, and remembers
 *     the other side of a transfer and the transfer fields that side had;
 *   * putting one back restores the row under its own id, its splits and the
 *     balance, links the transfer again only when the other side is still
 *     there and still on its own, and a pair deleted whole comes back whole;
 *   * an import is one entry; undoing it moves the chosen rows to the Trash,
 *     marked with the import;
 *   * thirty days, counted when the Trash is looked at (nothing runs here
 *     while the page is closed).
 *
 * Two things the browser's store has no way to hold, and says so by absence:
 * attached files (there is no account to keep one with) and the bank feed's
 * record of a deletion (there is no feed).
 *
 * The store has no ledger of how a row was written, so an import keeps its
 * own copy of each row as it arrived: that is what "changed since" is read
 * against.
 */
import type { Account, Transaction, TransactionSplit } from '../../types';
import {
  TRASH_KEEPS_DAYS,
  type ImportRun,
  type ImportRunDraft,
  type ImportRunKind,
  type ImportRunRow,
  type TrashEntry
} from '../../types/undo';
import { normalizeTransactionDates } from '../../utils/dateBoundary';
import { toDecimal } from '../../utils/decimal';

/** What this module needs of a store: whole collections, by key. */
export interface UndoCollections {
  get<T>(key: string): Promise<T | null>;
  set<T>(key: string, value: T): Promise<void>;
}

/** The five collections it reads and writes. */
export interface UndoKeys {
  transactions: string;
  splits: string;
  accounts: string;
  trash: string;
  importRuns: string;
}

/** The fields that make a row one side of a transfer. */
type TransferFields = Pick<Transaction, 'type' | 'category' | 'transferAccountId' | 'categoryConfirmed' | 'needsReview'>;

interface StoredTrashEntry {
  id: string;
  accountId: string;
  deletedAt: string;
  transaction: Transaction;
  splits: TransactionSplit[];
  counterpartId: string | null;
  counterpartBefore: TransferFields | null;
  ownBefore: TransferFields | null;
  importRunId: string | null;
}

interface StoredImportRun {
  id: string;
  accountId: string;
  kind: ImportRunKind;
  fileName: string | null;
  createdAt: string;
  undoneAt: string | null;
  /** The rows it wrote, by id. */
  rowIds: string[];
  /** Each of those rows as it arrived. */
  asImported: Transaction[];
}

/**
 * Newest first, for two moments held as ISO text. ISO moments in UTC order
 * as their characters do, so this is a comparison of instants and asks no
 * region how to sort.
 */
const newestFirst = (a: string, b: string): number => (a < b ? 1 : a > b ? -1 : 0);

const read = async <T>(store: UndoCollections, key: string): Promise<T[]> => (await store.get<T[]>(key)) ?? [];

const readTransactions = async (store: UndoCollections, keys: UndoKeys): Promise<Transaction[]> =>
  normalizeTransactionDates(await read<Transaction>(store, keys.transactions));

const transferFieldsOf = (row: Transaction): TransferFields => ({
  type: row.type,
  category: row.category,
  transferAccountId: row.transferAccountId,
  categoryConfirmed: row.categoryConfirmed,
  needsReview: row.needsReview
});

const moveBalance = async (store: UndoCollections, keys: UndoKeys, accountId: string, by: number): Promise<void> => {
  const accounts = await read<Account>(store, keys.accounts);
  await store.set(
    keys.accounts,
    accounts.map(account =>
      account.id === accountId
        ? { ...account, balance: toDecimal(account.balance || 0).plus(toDecimal(by)).toNumber() }
        : account
    )
  );
};

/**
 * Keep one row that is about to be deleted by hand. Called BEFORE the row
 * leaves the ledger, with the ledger as it stands.
 */
export async function keepInTrash(
  store: UndoCollections,
  keys: UndoKeys,
  deleted: Transaction,
  now: Date,
  importRunId: string | null = null
): Promise<void> {
  const [ledger, splits, trash] = await Promise.all([
    readTransactions(store, keys),
    read<TransactionSplit>(store, keys.splits),
    read<StoredTrashEntry>(store, keys.trash)
  ]);

  let counterpartId: string | null = deleted.linkedTransferId ?? null;
  const counterpart = counterpartId ? ledger.find(row => row.id === counterpartId) : undefined;
  const counterpartBefore = counterpart ? transferFieldsOf(counterpart) : null;
  let ownBefore: TransferFields | null = null;

  // The second side of a pair whose first side is already here: that entry
  // named this row as its other side and kept the fields it had then.
  if (counterpartId === null) {
    const partner = [...trash]
      .sort((a, b) => newestFirst(a.deletedAt, b.deletedAt))
      .find(entry => entry.counterpartId === deleted.id);
    if (partner) {
      counterpartId = partner.id;
      ownBefore = partner.counterpartBefore;
    }
  }

  const entry: StoredTrashEntry = {
    id: deleted.id,
    accountId: deleted.accountId,
    deletedAt: now.toISOString(),
    transaction: deleted,
    splits: splits.filter(line => line.transactionId === deleted.id).sort((a, b) => a.sortOrder - b.sortOrder),
    counterpartId,
    counterpartBefore,
    ownBefore,
    importRunId
  };
  await store.set(keys.trash, [...trash.filter(other => other.id !== deleted.id), entry]);
  await store.set(keys.splits, splits.filter(line => line.transactionId !== deleted.id));
}

const expired = (entry: StoredTrashEntry, now: Date): boolean => {
  const cutoff = new Date(now.getTime());
  cutoff.setDate(cutoff.getDate() - TRASH_KEEPS_DAYS);
  return new Date(entry.deletedAt).getTime() < cutoff.getTime();
};

/** Every entry, newest first, with anything past thirty days removed first. */
export async function listTrash(store: UndoCollections, keys: UndoKeys, now: Date): Promise<TrashEntry[]> {
  const stored = await read<StoredTrashEntry>(store, keys.trash);
  const kept = stored.filter(entry => !expired(entry, now));
  if (kept.length !== stored.length) await store.set(keys.trash, kept);

  return kept
    .sort((a, b) => newestFirst(a.deletedAt, b.deletedAt))
    .map(entry => ({
      id: entry.id,
      accountId: entry.accountId,
      deletedAt: new Date(entry.deletedAt),
      transaction: normalizeTransactionDates([entry.transaction])[0],
      splitCount: entry.splits.length,
      counterpartId: entry.counterpartId,
      importRunId: entry.importRunId
    }));
}

/** Put one entry back exactly as it was. Rejects in prose, changing nothing. */
export async function restoreFromTrash(store: UndoCollections, keys: UndoKeys, id: string): Promise<Transaction> {
  const [trash, ledger, splits, accounts] = await Promise.all([
    read<StoredTrashEntry>(store, keys.trash),
    readTransactions(store, keys),
    read<TransactionSplit>(store, keys.splits),
    read<Account>(store, keys.accounts)
  ]);
  const entry = trash.find(candidate => candidate.id === id);
  if (!entry) throw new Error('That transaction is no longer in the Trash.');
  if (ledger.some(row => row.id === id)) {
    throw new Error(
      'This transaction has come in again since it was deleted, so putting it back would count it twice. It was left in the Trash.'
    );
  }
  if (!accounts.some(account => account.id === entry.accountId)) {
    throw new Error('The account this transaction was in is no longer here, so it could not be put back.');
  }

  // The links are rebuilt from what still exists, never copied.
  const { linkedTransferId: _wasLinked, linkedTransferSplitId: _wasSplitLinked, ...unlinked } =
    normalizeTransactionDates([entry.transaction])[0];
  const counterpart = entry.counterpartId ? ledger.find(row => row.id === entry.counterpartId) : undefined;
  const relink = counterpart !== undefined && !counterpart.linkedTransferId && !counterpart.linkedTransferSplitId;

  const restored: Transaction = relink && entry.counterpartId
    ? { ...unlinked, ...(entry.ownBefore ?? {}), linkedTransferId: entry.counterpartId }
    : unlinked;
  const nextLedger = ledger.map(row =>
    relink && row.id === entry.counterpartId
      ? { ...row, ...(entry.counterpartBefore ?? {}), linkedTransferId: id }
      : row
  );

  await store.set(keys.transactions, [...nextLedger, restored]);
  await store.set(keys.splits, [...splits.filter(line => line.transactionId !== id), ...entry.splits]);
  await store.set(keys.trash, trash.filter(candidate => candidate.id !== id));
  await moveBalance(store, keys, restored.accountId, restored.amount);
  return restored;
}

/** Remove entries for good: the ones named, or every one. How many went. */
export async function emptyTrash(store: UndoCollections, keys: UndoKeys, ids?: readonly string[]): Promise<number> {
  const trash = await read<StoredTrashEntry>(store, keys.trash);
  const kept = ids === undefined ? [] : trash.filter(entry => !ids.includes(entry.id));
  await store.set(keys.trash, kept);
  return trash.length - kept.length;
}

/** Record that these rows, just written, came in as one import. */
export async function recordImportRun(
  store: UndoCollections,
  keys: UndoKeys,
  run: { id: string; accountId: string; draft: ImportRunDraft; rowIds: readonly string[] },
  now: Date
): Promise<void> {
  const [runs, ledger] = await Promise.all([read<StoredImportRun>(store, keys.importRuns), readTransactions(store, keys)]);
  const written = ledger.filter(row => run.rowIds.includes(row.id));
  const fileName = run.draft.fileName?.trim().slice(0, 255) ?? '';
  await store.set(keys.importRuns, [
    ...runs,
    {
      id: run.id,
      accountId: run.accountId,
      kind: run.draft.kind,
      fileName: fileName === '' ? null : fileName,
      createdAt: now.toISOString(),
      undoneAt: null,
      rowIds: written.map(row => row.id),
      asImported: written
    } satisfies StoredImportRun
  ]);
}

/** Every recorded import, newest first, with where its rows are now. */
export async function listImportRuns(store: UndoCollections, keys: UndoKeys): Promise<ImportRun[]> {
  const [runs, ledger, trash] = await Promise.all([
    read<StoredImportRun>(store, keys.importRuns),
    readTransactions(store, keys),
    read<StoredTrashEntry>(store, keys.trash)
  ]);
  const inLedger = new Set(ledger.map(row => row.id));
  const inTrash = new Set(trash.map(entry => entry.id));
  return [...runs]
    .sort((a, b) => newestFirst(a.createdAt, b.createdAt))
    .map(run => ({
      id: run.id,
      accountId: run.accountId,
      kind: run.kind,
      fileName: run.fileName,
      createdAt: new Date(run.createdAt),
      undoneAt: run.undoneAt ? new Date(run.undoneAt) : null,
      rowsInLedger: run.rowIds.filter(id => inLedger.has(id)).length,
      rowsInTrash: run.rowIds.filter(id => inTrash.has(id)).length
    }));
}

const NOT_LISTED = 'That import is no longer listed for this account.';

/** One import's rows that are still in the ledger, each beside how it arrived. */
export async function listImportRunRows(store: UndoCollections, keys: UndoKeys, runId: string): Promise<ImportRunRow[]> {
  const [runs, ledger] = await Promise.all([read<StoredImportRun>(store, keys.importRuns), readTransactions(store, keys)]);
  const run = runs.find(candidate => candidate.id === runId);
  if (!run) throw new Error(NOT_LISTED);
  const arrived = new Map(normalizeTransactionDates(run.asImported).map(row => [row.id, row]));
  return ledger
    .filter(row => run.rowIds.includes(row.id))
    .sort((a, b) => a.date.getTime() - b.date.getTime())
    .map(transaction => ({ transaction, asImported: arrived.get(transaction.id) ?? null }));
}

/** Remove the chosen rows of one import into the Trash. How many went. */
export async function undoImportRun(
  store: UndoCollections,
  keys: UndoKeys,
  runId: string,
  ids: readonly string[],
  now: Date
): Promise<number> {
  const runs = await read<StoredImportRun>(store, keys.importRuns);
  const run = runs.find(candidate => candidate.id === runId);
  if (!run) throw new Error(NOT_LISTED);

  const wanted = [...new Set(ids)];
  const before = await readTransactions(store, keys);
  if (wanted.some(id => !run.rowIds.includes(id) || !before.some(row => row.id === id))) {
    throw new Error(
      'One of those transactions did not come from this import, or is no longer in the ledger. Nothing was removed.'
    );
  }

  for (const id of wanted) {
    const ledger = await readTransactions(store, keys);
    const row = ledger.find(candidate => candidate.id === id);
    if (!row) continue;
    await keepInTrash(store, keys, row, now, runId);
    await store.set(
      keys.transactions,
      ledger
        .filter(candidate => candidate.id !== id)
        .map(candidate => {
          if (candidate.linkedTransferId !== id) return candidate;
          const { linkedTransferId: _gone, ...rest } = candidate;
          return rest;
        })
    );
    await moveBalance(store, keys, row.accountId, -row.amount);
  }

  await store.set(
    keys.importRuns,
    runs.map(candidate =>
      candidate.id === runId ? { ...candidate, undoneAt: candidate.undoneAt ?? now.toISOString() } : candidate
    )
  );
  return wanted.length;
}
