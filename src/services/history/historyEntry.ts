/**
 * One stored entry of the ledger's record, as the app reads it.
 *
 * Both engines store the same six columns with whole rows before and after,
 * so there is one reader. How a transaction's row is read is each engine's
 * own (`transactionFromDbRow`, the desktop's `toTransaction`), and is handed
 * in: this module is loaded by both editions and may reach neither's store.
 *
 * AN ENTRY IS NEVER DROPPED for being hard to read. A record with a hole in
 * it that says nothing is worse than an entry that says its details could not
 * be read.
 */
import { mapAccountFromDb } from '../api/accountMapping';
import type { Account, Transaction } from '../../types';
import type { LedgerHistoryAction, LedgerHistoryEntry, LedgerHistorySubject } from '../../types/ledgerHistory';

export type TransactionReader = (row: Record<string, unknown>) => Transaction | null;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const isAction = (value: unknown): value is LedgerHistoryAction =>
  value === 'create' || value === 'update' || value === 'delete';

const nameOf = (image: unknown): string | null =>
  isRecord(image) && typeof image.name === 'string' && image.name !== '' ? image.name : null;

/** An account's row, or null when the image is not one (a restore's own entry is not). */
const accountOf = (image: unknown): Account | null =>
  isRecord(image) && nameOf(image) !== null ? mapAccountFromDb(image) : null;

const subjectOf = (row: Record<string, unknown>, readTransaction: TransactionReader): LedgerHistorySubject => {
  const { before_data: before, after_data: after } = row;
  if (row.entity === 'transaction') {
    return {
      kind: 'transaction',
      before: isRecord(before) ? readTransaction(before) : null,
      after: isRecord(after) ? readTransaction(after) : null
    };
  }
  if (row.entity === 'account') return { kind: 'account', before: accountOf(before), after: accountOf(after) };
  return {
    kind: 'named',
    what: typeof row.entity === 'string' ? row.entity : '',
    before: nameOf(before),
    after: nameOf(after)
  };
};

/** Null only when it is not an entry at all: no id, no moment or no action. */
export function historyEntryFrom(row: unknown, readTransaction: TransactionReader): LedgerHistoryEntry | null {
  if (!isRecord(row) || typeof row.id !== 'string' || typeof row.created_at !== 'string' || !isAction(row.action)) {
    return null;
  }
  const at = new Date(row.created_at);
  if (Number.isNaN(at.getTime())) return null;
  return { id: row.id, at, action: row.action, subject: subjectOf(row, readTransaction) };
}
