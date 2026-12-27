import { describe, expect, it } from 'vitest';
import type { Account, Transaction } from '../types';
import type { LedgerHistoryEntry, LedgerHistorySubject } from '../types/ledgerHistory';
import { describeHistoryEntry, type HistoryNames } from './ledgerHistoryWords';

/** Every name and figure here is invented. */
const names: HistoryNames = {
  account: id => ({ everyday: { name: 'Everyday', currency: 'GBP' }, euro: { name: 'Euro', currency: 'EUR' } })[id],
  category: id => ({ food: 'Food : Groceries' })[id]
};
const row = (extra: Partial<Transaction> = {}): Transaction => ({
  id: 't', accountId: 'everyday', amount: -12.5, date: new Date('2026-11-20T12:00:00Z'),
  description: 'Corner shop', category: 'food', type: 'expense', ...extra
});
const account = (extra: Partial<Account> = {}): Account => ({
  id: 'everyday', name: 'Everyday', type: 'current', balance: 10, currency: 'GBP', lastUpdated: new Date(0), ...extra
});
const entry = (action: LedgerHistoryEntry['action'], subject: LedgerHistorySubject): LedgerHistoryEntry => ({
  id: 'e', at: new Date('2026-12-01T10:00:00Z'), action, subject
});
const changed = (before: Partial<Transaction>, after: Partial<Transaction>) =>
  describeHistoryEntry(entry('update', { kind: 'transaction', before: row(before), after: row(after) }), names);

describe('an entry of the record, in words', () => {
  it('says each difference with what it was and what it became', () => {
    const said = changed({ amount: -12.5, notes: '' }, { amount: -13, notes: 'milk', category: 'gone', cleared: true });
    expect(said.what).toBe('Transaction changed');
    expect(said.title).toBe('Corner shop');
    expect(said.changes).toEqual([
      { label: 'Amount', before: '(£12.50)', after: '(£13.00)' },
      { label: 'Category', before: 'Food : Groceries', after: 'a category since deleted' },
      { label: 'Notes', before: 'nothing', after: 'milk' },
      { label: 'Ticked', before: 'No', after: 'Yes' }
    ]);
    expect(said.note).toBeNull();
  });

  it('never puts a pound sign on an account it cannot find, nor shows an id', () => {
    const said = changed({ accountId: 'euro' }, { accountId: '0f0f-unknown' });
    expect(said.changes).toEqual([{ label: 'Account', before: 'Euro', after: 'an account that is gone' }]);
    expect(said.facts[0]).toBe('-12.50');
    expect(said.facts.join()).not.toContain('0f0f');
  });

  it('says so when only something the app keeps for itself moved', () => {
    const said = changed({ importRunId: null }, { importRunId: 'run' });
    expect(said.changes).toEqual([]);
    expect(said.note).toMatch(/Nothing you would see changed/);
  });

  it('describes what was added or deleted by its facts, not as a list of changes', () => {
    const said = describeHistoryEntry(entry('delete', { kind: 'transaction', before: row(), after: null }), names);
    expect(said).toMatchObject({ what: 'Transaction deleted', changes: [], note: null });
    expect(said.facts).toEqual(['(£12.50)', 'Everyday', '20/11/2026', 'Food : Groceries']);
  });

  it('shows only the end of an account number and a sort code', () => {
    const said = describeHistoryEntry(
      entry('update', {
        kind: 'account',
        before: account({ accountNumber: '', sortCode: '' }),
        after: account({ accountNumber: '00012345', sortCode: '00-00-67', bankBalance: 0 })
      }),
      names
    );
    expect(said.changes).toEqual([
      // Nought is a balance, and is not the same as having none.
      { label: 'Bank balance', before: 'nothing', after: '£0.00' },
      { label: 'Sort code', before: 'nothing', after: 'ending 67' },
      { label: 'Account number', before: 'nothing', after: 'ending 2345' }
    ]);
  });

  it('names the other kinds, and admits what it does not read', () => {
    const named = (before: string | null, after: string | null) =>
      describeHistoryEntry(entry('update', { kind: 'named', what: 'category', before, after }), names);
    expect(named('Food', 'Groceries').changes).toEqual([{ label: 'Name', before: 'Food', after: 'Groceries' }]);
    expect(named('Food', 'Food').note).toBe('Its settings were changed. Its name was not.');
    expect(named(null, null).note).toBe('The details of this one could not be read.');
  });
});
