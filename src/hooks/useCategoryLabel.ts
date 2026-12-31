import { useMemo } from 'react';
import { useApp } from '../contexts/AppContextSupabase';
import { createCategoryLabeller, type CategoryLabelSubject } from '../utils/categoryLabel';
import type { Account, Transaction } from '../types';
import { useHistoricalAccounts } from './useHistoricalAccounts';

export interface RowCategoryLabels {
  /** What a row's Category reads: the cell, the sort and the search all ask it. */
  categoryLabel: (subject: CategoryLabelSubject) => string;
  /** The accounts the labels were made from, closed ones included when a row names one. */
  accounts: Account[];
}

/**
 * The category labels for a list of rows.
 *
 * A transfer to a closed account is named like any other. The closed list is
 * asked for only when a row, or a line of a split row, needs it, so an ordinary
 * list costs no extra request.
 */
export function useCategoryLabel(rows: readonly Transaction[]): RowCategoryLabels {
  const { accounts, categories, transactionSplits } = useApp();

  const namesClosedAccount = useMemo(() => {
    const open = new Set(accounts.map(account => account.id));
    const isClosed = (id: string | undefined): boolean => id !== undefined && id !== '' && !open.has(id);
    if (rows.some(row => isClosed(row.transferAccountId))) return true;
    const splitRows = new Set(rows.filter(row => row.isSplit === true).map(row => row.id));
    return splitRows.size > 0 &&
      transactionSplits.some(line => isClosed(line.transferAccountId) && splitRows.has(line.transactionId));
  }, [accounts, rows, transactionSplits]);

  const everyAccount = useHistoricalAccounts(accounts, namesClosedAccount);
  const categoryLabel = useMemo(
    () => createCategoryLabeller(categories, everyAccount, transactionSplits),
    [categories, everyAccount, transactionSplits]
  );

  return { categoryLabel, accounts: everyAccount };
}
