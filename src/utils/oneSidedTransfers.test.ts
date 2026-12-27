import { describe, expect, it } from 'vitest';
import type { Category, Transaction } from '../types';
import { findOneSidedTransfers } from './oneSidedTransfers';

const categories: Category[] = [
  { id: 'to-savings', name: 'To/From Savings', type: 'both', level: 'detail', isTransferCategory: true, accountId: 'savings' },
  { id: 'food', name: 'Food', type: 'expense', level: 'detail' },
];

const row = (id: string, over: Partial<Transaction> = {}): Transaction => ({
  id, date: new Date('2026-03-01'), description: id, amount: -50, type: 'transfer',
  accountId: 'current', category: '', cleared: false, ...over,
});

describe('findOneSidedTransfers', () => {
  it('lists a transfer with no link, and the account it names', () => {
    const found = findOneSidedTransfers([
      row('by-account', { transferAccountId: 'savings' }),
      row('by-category', { type: 'expense', category: 'to-savings' }),
      row('unnamed'),
    ], categories);
    expect(found.map(f => [f.row.id, f.namedAccountId])).toEqual([
      ['by-account', 'savings'], ['by-category', 'savings'], ['unnamed', undefined],
    ]);
  });

  it('does not take a row naming its own account at its word', () => {
    expect(findOneSidedTransfers([row('self', { transferAccountId: 'current' })], categories)[0].namedAccountId)
      .toBeUndefined();
  });

  it('leaves out what can neither be linked nor given another side', () => {
    expect(findOneSidedTransfers([
      row('linked', { linkedTransferId: 'x' }),
      row('split', { isSplit: true }),
      row('archived', { archived: true }),
      row('zero', { amount: 0 }),
      row('spending', { type: 'expense', category: 'food' }),
    ], categories)).toEqual([]);
  });

  it('puts the newest first', () => {
    expect(findOneSidedTransfers([
      row('old', { date: new Date('2020-01-01') }), row('new', { date: new Date('2026-01-01') }),
    ], categories).map(f => f.row.id)).toEqual(['new', 'old']);
  });
});
