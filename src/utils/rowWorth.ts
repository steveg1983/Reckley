import type { Transaction } from '../types';
import type { DecimalInstance } from './decimal';

/** A payment in the reader's currency on its own day, or null when there is no rate for it. */
export type RowWorth = (row: Pick<Transaction, 'accountId' | 'date' | 'amount'>) => DecimalInstance | null;
