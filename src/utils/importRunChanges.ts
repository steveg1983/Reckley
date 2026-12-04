/**
 * What has happened to an imported row since it arrived.
 *
 * Owner's ruling on undoing an import (3 Dec 2026), "show them, I choose":
 * rows nobody has touched are offered for removal already ticked; rows that
 * have been edited, re-filed, ticked, reconciled or linked since are listed
 * apart with WHAT changed, unticked, and the person ticks any they still want
 * removed.
 *
 * So this answers one question per row, in words: what is different from the
 * row the import wrote? An empty answer is the only thing that may be called
 * untouched. A row whose arrival cannot be read is never called untouched:
 * "nothing changed" must be a finding, not the absence of one.
 *
 * Being marked reviewed is NOT a change. Every imported row arrives for
 * review, and looking at one is not deciding anything about it.
 *
 * Pure: it reads two rows and a set of ids, and knows no store.
 */
import type { Transaction } from '../types';
import type { ImportRunRow } from '../types/undo';
import { dayOf } from './dayKey';
import { toDecimal } from './decimal';

/** One thing that differs, as a short phrase that completes "This row has been …" or names a state. */
export type ImportRowChange =
  | 'reconciled'
  | 'now the bank feed’s own row'
  | 'linked as a transfer'
  | 'split'
  | 'amount changed'
  | 'date changed'
  | 'description changed'
  | 're-filed'
  | 'category confirmed'
  | 'ticked'
  | 'notes changed'
  | 'tags changed'
  | 'moved to another account'
  | 'how it arrived is not recorded';

const sameTags = (a: Transaction, b: Transaction): boolean => {
  const left = [...(a.tags ?? [])].sort();
  const right = [...(b.tags ?? [])].sort();
  return left.length === right.length && left.every((tag, index) => tag === right[index]);
};

const blank = (value: string | undefined | null): string => (value ?? '').trim();

/**
 * Everything about `row` that differs from how the import wrote it, most
 * consequential first. Empty means untouched.
 *
 * `fedIds` are the rows the bank feed has since taken as its own (the port's
 * `getBankFedTransactionIds`): removing one of those tells the feed the
 * payment was deleted, so it is always said.
 */
export function changesSinceImport(row: ImportRunRow, fedIds: ReadonlySet<string>): ImportRowChange[] {
  const now = row.transaction;
  const then = row.asImported;
  if (then === null) return ['how it arrived is not recorded'];

  const changes: ImportRowChange[] = [];
  if (now.reconciled === true && then.reconciled !== true) changes.push('reconciled');
  if (fedIds.has(now.id)) changes.push('now the bank feed’s own row');
  if (
    blank(now.linkedTransferId) !== blank(then.linkedTransferId) ||
    blank(now.linkedTransferSplitId) !== blank(then.linkedTransferSplitId) ||
    (now.type === 'transfer') !== (then.type === 'transfer')
  ) {
    changes.push('linked as a transfer');
  }
  if ((now.isSplit === true) !== (then.isSplit === true)) changes.push('split');
  if (!toDecimal(now.amount).equals(toDecimal(then.amount))) changes.push('amount changed');
  if (dayOf(now.date) !== dayOf(then.date)) changes.push('date changed');
  if (blank(now.description) !== blank(then.description)) changes.push('description changed');
  if (blank(now.category) !== blank(then.category)) {
    changes.push('re-filed');
  } else if (now.categoryConfirmed !== false && then.categoryConfirmed === false) {
    // The same category, but a guess the person has since confirmed.
    changes.push('category confirmed');
  }
  if ((now.cleared === true) !== (then.cleared === true)) changes.push('ticked');
  if (blank(now.notes) !== blank(then.notes)) changes.push('notes changed');
  if (!sameTags(now, then)) changes.push('tags changed');
  if (now.accountId !== then.accountId) changes.push('moved to another account');
  return changes;
}

export interface ImportRunReview {
  /** Rows nobody has touched: offered for removal already ticked. */
  untouched: ImportRunRow[];
  /** Rows changed since, each with what changed: listed apart, unticked. */
  changed: Array<{ row: ImportRunRow; changes: ImportRowChange[] }>;
}

/** Sort one import's rows into the two lists the undo dialog shows. */
export function reviewImportRun(rows: readonly ImportRunRow[], fedIds: ReadonlySet<string>): ImportRunReview {
  const review: ImportRunReview = { untouched: [], changed: [] };
  for (const row of rows) {
    const changes = changesSinceImport(row, fedIds);
    if (changes.length === 0) review.untouched.push(row);
    else review.changed.push({ row, changes });
  }
  return review;
}
