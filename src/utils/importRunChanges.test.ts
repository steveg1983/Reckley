import { describe, it, expect } from 'vitest';
import { changesSinceImport, reviewImportRun } from './importRunChanges';
import type { Transaction } from '../types';
import type { ImportRunRow } from '../types/undo';

const arrived: Transaction = {
  id: 't1',
  accountId: 'a1',
  date: new Date('2026-11-03T00:00:00'),
  amount: -12.5,
  description: 'CARD PAYMENT TO GROCER',
  category: 'food',
  categoryConfirmed: false,
  needsReview: true,
  type: 'expense',
  tags: ['weekly'],
  notes: '',
  cleared: false
};

const row = (now: Partial<Transaction>, then: Transaction | null = arrived): ImportRunRow => ({
  transaction: { ...arrived, ...now },
  asImported: then
});

const NONE: ReadonlySet<string> = new Set();

describe('changesSinceImport', () => {
  it('calls a row nobody has touched untouched', () => {
    expect(changesSinceImport(row({}), NONE)).toEqual([]);
  });

  it('does not count being marked reviewed as a change', () => {
    expect(changesSinceImport(row({ needsReview: false }), NONE)).toEqual([]);
  });

  it('does not count the order of tags or stray spaces as a change', () => {
    expect(changesSinceImport(row({ description: ' CARD PAYMENT TO GROCER ' }), NONE)).toEqual([]);
    expect(
      changesSinceImport(
        row({ tags: ['b', 'a'] }, { ...arrived, tags: ['a', 'b'] }),
        NONE
      )
    ).toEqual([]);
  });

  it('names each thing a person may have done', () => {
    expect(changesSinceImport(row({ category: 'home' }), NONE)).toEqual(['re-filed']);
    expect(changesSinceImport(row({ categoryConfirmed: true }), NONE)).toEqual(['category confirmed']);
    expect(changesSinceImport(row({ cleared: true }), NONE)).toEqual(['ticked']);
    expect(changesSinceImport(row({ description: 'Grocer' }), NONE)).toEqual(['description changed']);
    expect(changesSinceImport(row({ amount: -12.51 }), NONE)).toEqual(['amount changed']);
    expect(changesSinceImport(row({ date: new Date('2026-11-04T00:00:00') }), NONE)).toEqual(['date changed']);
    expect(changesSinceImport(row({ notes: 'for the party' }), NONE)).toEqual(['notes changed']);
    expect(changesSinceImport(row({ tags: [] }), NONE)).toEqual(['tags changed']);
    expect(changesSinceImport(row({ isSplit: true }), NONE)).toEqual(['split']);
    expect(changesSinceImport(row({ accountId: 'a2' }), NONE)).toEqual(['moved to another account']);
  });

  it('says a linked transfer once, however it shows', () => {
    expect(
      changesSinceImport(row({ type: 'transfer', linkedTransferId: 't9', category: '' }), NONE)
    ).toEqual(['linked as a transfer', 're-filed']);
  });

  it('puts the most consequential first: reconciled, then the feed, then the rest', () => {
    expect(
      changesSinceImport(row({ reconciled: true, cleared: true, category: 'home' }), new Set(['t1']))
    ).toEqual(['reconciled', 'now the bank feed’s own row', 're-filed', 'ticked']);
  });

  it('never calls a row untouched when how it arrived cannot be read', () => {
    expect(changesSinceImport(row({}, null), NONE)).toEqual(['how it arrived is not recorded']);
  });

  it('compares money as money, not as binary fractions', () => {
    expect(changesSinceImport(row({ amount: 0.1 + 0.2 }, { ...arrived, amount: 0.3 }), NONE)).toEqual([
      'amount changed'
    ]);
    expect(changesSinceImport(row({ amount: -12.5 }, { ...arrived, amount: -12.50 }), NONE)).toEqual([]);
  });
});

describe('reviewImportRun', () => {
  it('sorts rows into untouched and changed, keeping each list in the order given', () => {
    const rows = [
      row({ id: 'u1' }, { ...arrived, id: 'u1' }),
      row({ id: 'c1', cleared: true }, { ...arrived, id: 'c1' }),
      row({ id: 'u2' }, { ...arrived, id: 'u2' })
    ];

    const review = reviewImportRun(rows, NONE);

    expect(review.untouched.map(r => r.transaction.id)).toEqual(['u1', 'u2']);
    expect(review.changed).toEqual([{ row: rows[1], changes: ['ticked'] }]);
  });
});
