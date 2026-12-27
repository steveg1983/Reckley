/**
 * The ledger's own record of what was changed, as a screen reads it.
 *
 * Each engine that keeps one writes an entry in the same unit as the change
 * itself, so a change cannot land without its entry. The cloud keeps it in
 * `financial_audit_log`, the desktop edition in the table of the same name in
 * the ledger file. The browser's own store (the demo) keeps none.
 *
 * WHO MADE A CHANGE IS NOT HERE, on purpose. The record names a person only
 * when the browser wrote straight to the database. A deletion pressed by a
 * person and a row brought in by the bank feed both go through the server and
 * are stored the same way, so a "who" built from it would be a guess.
 */
import type { Account, Transaction } from './index';

export type LedgerHistoryAction = 'create' | 'update' | 'delete';

/** What a person may narrow the list to. Other kinds are in the whole list. */
export type LedgerHistoryKind = 'transaction' | 'account' | 'category';

/** What an entry is about. An image that could not be read is null. */
export type LedgerHistorySubject =
  | { kind: 'transaction'; before: Transaction | null; after: Transaction | null }
  | { kind: 'account'; before: Account | null; after: Account | null }
  /** Everything else the record holds is known here by its name alone. */
  | { kind: 'named'; what: string; before: string | null; after: string | null };

export interface LedgerHistoryEntry {
  id: string;
  /** When it was recorded. */
  at: Date;
  action: LedgerHistoryAction;
  subject: LedgerHistorySubject;
}

export interface LedgerHistoryQuery {
  kind?: LedgerHistoryKind;
  action?: LedgerHistoryAction;
  /** Recorded at or after this moment. */
  from?: Date;
  /** Recorded before this moment. */
  until?: Date;
  /** Words in a transaction's description, or in the name of anything else. */
  search?: string;
  /** The `next` of the page before: the entries older than it. */
  after?: string;
  /** How many entries, at most. */
  limit: number;
}

export interface LedgerHistoryPage {
  /**
   * Whether this engine keeps a record at all. False is not "nothing has
   * changed", and a screen must not say that it is.
   */
  recorded: boolean;
  /** Newest first. */
  entries: LedgerHistoryEntry[];
  /** Pass as `after` for the entries older than these. Null when there are none. */
  next: string | null;
}
