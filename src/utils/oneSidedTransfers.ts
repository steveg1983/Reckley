import type { Category, Transaction } from '../types';
import { toDecimal } from './decimal';
import { buildCategoryKindLookup, classifyFlow } from './incomeExpense';
import { transferCategoryAccounts } from './portfolioSummary';

/** A transfer whose other half is not linked to it. */
export interface OneSidedTransfer {
  row: Transaction;
  /** The account the row itself says the money moved to or from, when it says. */
  namedAccountId?: string;
}

/**
 * Every transfer with no linked other side, newest first.
 *
 * The pair search (`transferSweep`) looks only at rows NOT yet called
 * transfers, so none of these is ever offered there. This is their own list.
 *
 * Left out, because neither linking nor creating is possible: a split (its
 * lines carry their own links), a zero amount, and an archived row, which is
 * out of the register.
 */
export function findOneSidedTransfers(
  transactions: readonly Transaction[],
  categories: Category[]
): OneSidedTransfer[] {
  const kinds = buildCategoryKindLookup(categories);
  const categoryAccounts = transferCategoryAccounts(categories);

  const found: OneSidedTransfer[] = [];
  for (const row of transactions) {
    if (row.linkedTransferId || row.isSplit || row.archived === true) continue;
    if (toDecimal(row.amount).isZero()) continue;
    if (classifyFlow(row, kinds) !== 'transfer') continue;
    const named = row.transferAccountId || categoryAccounts.get(row.category);
    // A row naming its own account names nothing: a transfer needs two.
    found.push(named && named !== row.accountId ? { row, namedAccountId: named } : { row });
  }
  return found.sort((a, b) => new Date(b.row.date).getTime() - new Date(a.row.date).getTime());
}
