/**
 * Undo: the Trash, and a file import as one thing.
 *
 * Owner's rulings, 3 Dec 2026. A transaction deleted by hand is kept in the
 * Trash for thirty days with its split lines and can be put back exactly as
 * it was. Each statement-file import made from now on is recorded as one
 * entry and can be undone: the rows a person chooses go to the Trash, so the
 * undo can itself be undone.
 *
 * These are the shapes every engine answers in. Pure types and one number:
 * nothing here knows where a ledger is kept.
 */
import type { Transaction } from './index';

/** How long the Trash keeps an entry. The database's copy is `purge_expired_trash`. */
export const TRASH_KEEPS_DAYS = 30;

/** One deleted transaction, as it was on the day it was deleted. */
export interface TrashEntry {
  /** The transaction's own id: a restored row is the row it was. */
  id: string;
  accountId: string;
  deletedAt: Date;
  /** The whole row as it stood. Never in a balance while it is here. */
  transaction: Transaction;
  /** How many split lines went with it. */
  splitCount: number;
  /** The other side, when it was a linked transfer. */
  counterpartId: string | null;
  /** The import an undo removed it from, when that is how it got here. */
  importRunId: string | null;
}

/** The kinds of statement file an import can be recorded for. */
export type ImportRunKind = 'csv' | 'ofx' | 'qif';

/** One file imported into one account. */
export interface ImportRun {
  id: string;
  accountId: string;
  kind: ImportRunKind;
  fileName: string | null;
  createdAt: Date;
  /** Set once any of it has been undone; an undone import takes no more rows. */
  undoneAt: Date | null;
  /** Rows it brought in that are still in the ledger. */
  rowsInLedger: number;
  /** Rows it brought in that an undo has put in the Trash. */
  rowsInTrash: number;
}

/** One row of an import as it is now, beside how it arrived. */
export interface ImportRunRow {
  transaction: Transaction;
  /**
   * The row as the import wrote it, from the ledger's own record of that
   * write. Null when that record cannot be read: the row is then treated as
   * changed, because "untouched" must never be a guess.
   */
  asImported: Transaction | null;
}

/** What naming an import on the way in takes. */
export interface ImportRunDraft {
  kind: ImportRunKind;
  fileName?: string;
}

/** The day an entry leaves the Trash for good. */
export const trashExpiryOf = (deletedAt: Date): Date => {
  const expiry = new Date(deletedAt.getTime());
  expiry.setDate(expiry.getDate() + TRASH_KEEPS_DAYS);
  return expiry;
};
