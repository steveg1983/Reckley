import { describe, it, expect, beforeEach } from 'vitest';
import {
  emptyTrash,
  keepInTrash,
  listImportRunRows,
  listImportRuns,
  listTrash,
  recordImportRun,
  restoreFromTrash,
  undoImportRun,
  type UndoCollections,
  type UndoKeys
} from './browserUndoStore';
import type { Account, Transaction, TransactionSplit } from '../../types';

const KEYS: UndoKeys = {
  transactions: 'transactions',
  splits: 'splits',
  accounts: 'accounts',
  trash: 'trash',
  importRuns: 'import_runs'
};

/** A real store, in memory, that keeps what it is given as JSON would. */
function memoryStore(): UndoCollections & { dump<T>(key: string): T[] } {
  const held = new Map<string, string>();
  return {
    async get<T>(key: string): Promise<T | null> {
      const raw = held.get(key);
      return raw === undefined ? null : (JSON.parse(raw) as T);
    },
    async set<T>(key: string, value: T): Promise<void> {
      held.set(key, JSON.stringify(value));
    },
    dump<T>(key: string): T[] {
      const raw = held.get(key);
      return raw === undefined ? [] : (JSON.parse(raw) as T[]);
    }
  };
}

const NOW = new Date('2026-12-04T10:00:00.000Z');
const daysAfter = (days: number): Date => new Date(NOW.getTime() + days * 24 * 60 * 60 * 1000);

const account = (id: string, balance: number): Account => ({
  id,
  name: id,
  type: 'current',
  balance,
  currency: 'GBP',
  lastUpdated: NOW
});

const row = (id: string, accountId: string, amount: number, extra: Partial<Transaction> = {}): Transaction => ({
  id,
  accountId,
  amount,
  date: new Date('2026-11-20T00:00:00.000Z'),
  description: id,
  category: 'food',
  type: amount < 0 ? 'expense' : 'income',
  ...extra
});

/** What the engine's delete does around `keepInTrash`: keep, remove, unlink, move the balance. */
async function deleteByHand(store: ReturnType<typeof memoryStore>, id: string, at: Date = NOW): Promise<void> {
  const ledger = store.dump<Transaction>(KEYS.transactions);
  const target = ledger.find(candidate => candidate.id === id);
  if (!target) throw new Error(`no ${id}`);
  await keepInTrash(store, KEYS, { ...target, date: new Date(target.date) }, at);
  await store.set(
    KEYS.transactions,
    ledger
      .filter(candidate => candidate.id !== id)
      .map(candidate => {
        if (candidate.linkedTransferId !== id) return candidate;
        const { linkedTransferId: _gone, ...rest } = candidate;
        return rest;
      })
  );
  const accounts = store.dump<Account>(KEYS.accounts);
  await store.set(
    KEYS.accounts,
    accounts.map(a => (a.id === target.accountId ? { ...a, balance: a.balance - target.amount } : a))
  );
}

const balanceOf = (store: ReturnType<typeof memoryStore>, id: string): number =>
  store.dump<Account>(KEYS.accounts).find(a => a.id === id)?.balance ?? Number.NaN;

const ledgerRow = (store: ReturnType<typeof memoryStore>, id: string): Transaction | undefined =>
  store.dump<Transaction>(KEYS.transactions).find(candidate => candidate.id === id);

describe('the browser store’s Trash', () => {
  let store: ReturnType<typeof memoryStore>;

  beforeEach(async () => {
    store = memoryStore();
    await store.set(KEYS.accounts, [account('current', -60), account('savings', 50)]);
    await store.set(KEYS.transactions, [
      row('shop', 'current', -10, { isSplit: true, cleared: true, notes: 'kept' }),
      row('out', 'current', -50, {
        type: 'transfer',
        category: 'transfer-out',
        transferAccountId: 'savings',
        linkedTransferId: 'in'
      }),
      row('in', 'savings', 50, {
        type: 'transfer',
        category: 'transfer-in',
        transferAccountId: 'current',
        linkedTransferId: 'out'
      })
    ]);
    const splits: TransactionSplit[] = [
      { id: 's1', transactionId: 'shop', category: 'food', amount: -6, sortOrder: 0 },
      { id: 's2', transactionId: 'shop', category: 'home', amount: -4, sortOrder: 1 }
    ];
    await store.set(KEYS.splits, splits);
  });

  it('keeps the whole row and its splits, and puts both back with the balance', async () => {
    const before = ledgerRow(store, 'shop');
    await deleteByHand(store, 'shop');

    expect(ledgerRow(store, 'shop')).toBeUndefined();
    expect(store.dump(KEYS.splits)).toEqual([]);
    expect(balanceOf(store, 'current')).toBe(-50);
    const [entry] = await listTrash(store, KEYS, NOW);
    expect(entry).toMatchObject({ id: 'shop', accountId: 'current', splitCount: 2, counterpartId: null });
    expect(entry.transaction.date).toBeInstanceOf(Date);

    const restored = await restoreFromTrash(store, KEYS, 'shop');

    expect(restored.id).toBe('shop');
    expect(ledgerRow(store, 'shop')).toEqual(before);
    expect(store.dump<TransactionSplit>(KEYS.splits).map(line => line.id)).toEqual(['s1', 's2']);
    expect(balanceOf(store, 'current')).toBe(-60);
    expect(await listTrash(store, KEYS, NOW)).toEqual([]);
  });

  it('links a transfer again, and gives the other side back what it was', async () => {
    await deleteByHand(store, 'out');
    // The app re-files the side left behind as an ordinary row.
    await store.set(
      KEYS.transactions,
      store.dump<Transaction>(KEYS.transactions).map(candidate =>
        candidate.id === 'in' ? { ...candidate, type: 'income', category: '', transferAccountId: '' } : candidate
      )
    );

    await restoreFromTrash(store, KEYS, 'out');

    expect(ledgerRow(store, 'out')).toMatchObject({ linkedTransferId: 'in', type: 'transfer' });
    expect(ledgerRow(store, 'in')).toMatchObject({
      linkedTransferId: 'out',
      type: 'transfer',
      category: 'transfer-in',
      transferAccountId: 'current'
    });
  });

  it.each([
    ['the first side deleted, first', ['out', 'in']],
    ['the second side deleted, first', ['in', 'out']]
  ])('brings a pair deleted whole back whole: %s', async (_name, order) => {
    await deleteByHand(store, 'out', NOW);
    await store.set(
      KEYS.transactions,
      store.dump<Transaction>(KEYS.transactions).map(candidate =>
        candidate.id === 'in' ? { ...candidate, type: 'income', category: '', transferAccountId: '' } : candidate
      )
    );
    await deleteByHand(store, 'in', daysAfter(0.001));

    await restoreFromTrash(store, KEYS, order[0]);
    expect(ledgerRow(store, order[0])?.linkedTransferId).toBeUndefined();
    await restoreFromTrash(store, KEYS, order[1]);

    expect(ledgerRow(store, 'out')).toMatchObject({ linkedTransferId: 'in', type: 'transfer' });
    expect(ledgerRow(store, 'in')).toMatchObject({
      linkedTransferId: 'out',
      type: 'transfer',
      transferAccountId: 'current'
    });
    expect(balanceOf(store, 'current')).toBe(-60);
    expect(balanceOf(store, 'savings')).toBe(50);
  });

  it('leaves a transfer unlinked when its other side has been linked elsewhere', async () => {
    await deleteByHand(store, 'out');
    await store.set(KEYS.transactions, [
      ...store.dump<Transaction>(KEYS.transactions).map(candidate =>
        candidate.id === 'in' ? { ...candidate, linkedTransferId: 'other' } : candidate
      ),
      row('other', 'current', -50, { type: 'transfer', linkedTransferId: 'in' })
    ]);

    await restoreFromTrash(store, KEYS, 'out');

    expect(ledgerRow(store, 'out')?.linkedTransferId).toBeUndefined();
    expect(ledgerRow(store, 'in')?.linkedTransferId).toBe('other');
  });

  it('refuses, changing nothing, to put back a row that is in the ledger again', async () => {
    await deleteByHand(store, 'shop');
    await store.set(KEYS.transactions, [...store.dump<Transaction>(KEYS.transactions), row('shop', 'current', -10)]);
    const balance = balanceOf(store, 'current');

    await expect(restoreFromTrash(store, KEYS, 'shop')).rejects.toThrow('would count it twice');

    expect(balanceOf(store, 'current')).toBe(balance);
    expect(await listTrash(store, KEYS, NOW)).toHaveLength(1);
  });

  it('says so when the entry is not there', async () => {
    await expect(restoreFromTrash(store, KEYS, 'nothing')).rejects.toThrow('no longer in the Trash');
  });

  it('keeps an entry for thirty days and not a day more', async () => {
    await deleteByHand(store, 'shop');

    expect(await listTrash(store, KEYS, daysAfter(29))).toHaveLength(1);
    expect(await listTrash(store, KEYS, daysAfter(31))).toEqual([]);
    // Gone from the store, not merely from the answer.
    expect(store.dump(KEYS.trash)).toEqual([]);
  });

  it('empties the entries named, or all of them', async () => {
    await deleteByHand(store, 'shop');
    await deleteByHand(store, 'out');

    expect(await emptyTrash(store, KEYS, ['shop'])).toBe(1);
    expect((await listTrash(store, KEYS, NOW)).map(entry => entry.id)).toEqual(['out']);
    expect(await emptyTrash(store, KEYS)).toBe(1);
    expect(await listTrash(store, KEYS, NOW)).toEqual([]);
  });
});

describe('the browser store’s record of an import', () => {
  let store: ReturnType<typeof memoryStore>;

  beforeEach(async () => {
    store = memoryStore();
    await store.set(KEYS.accounts, [account('current', -9)]);
    await store.set(KEYS.transactions, [
      row('one', 'current', -2),
      row('two', 'current', -3),
      row('three', 'current', -4)
    ]);
    await recordImportRun(
      store,
      KEYS,
      { id: 'run', accountId: 'current', draft: { kind: 'csv', fileName: ' november.csv ' }, rowIds: ['one', 'two', 'three'] },
      NOW
    );
  });

  it('lists the import with where its rows are', async () => {
    expect(await listImportRuns(store, KEYS)).toEqual([
      {
        id: 'run',
        accountId: 'current',
        kind: 'csv',
        fileName: 'november.csv',
        createdAt: NOW,
        undoneAt: null,
        rowsInLedger: 3,
        rowsInTrash: 0
      }
    ]);
  });

  it('shows each row beside how it arrived, so a later edit can be seen', async () => {
    await store.set(
      KEYS.transactions,
      store.dump<Transaction>(KEYS.transactions).map(candidate =>
        candidate.id === 'two' ? { ...candidate, category: 'home' } : candidate
      )
    );

    const rows = await listImportRunRows(store, KEYS, 'run');

    const two = rows.find(candidate => candidate.transaction.id === 'two');
    expect(two?.transaction.category).toBe('home');
    expect(two?.asImported?.category).toBe('food');
  });

  it('undoes the rows chosen into the Trash, marked with the import, and keeps the rest', async () => {
    expect(await undoImportRun(store, KEYS, 'run', ['one', 'two'], NOW)).toBe(2);

    expect(store.dump<Transaction>(KEYS.transactions).map(candidate => candidate.id)).toEqual(['three']);
    expect(balanceOf(store, 'current')).toBe(-4);
    const trash = await listTrash(store, KEYS, NOW);
    expect(trash.map(entry => entry.importRunId)).toEqual(['run', 'run']);
    const [run] = await listImportRuns(store, KEYS);
    expect(run).toMatchObject({ rowsInLedger: 1, rowsInTrash: 2, undoneAt: NOW });

    // The undo can itself be undone.
    await restoreFromTrash(store, KEYS, 'one');
    expect((await listImportRuns(store, KEYS))[0]).toMatchObject({ rowsInLedger: 2, rowsInTrash: 1 });
    expect(balanceOf(store, 'current')).toBe(-6);
  });

  it('refuses a row that did not come from the import, and removes nothing', async () => {
    await store.set(KEYS.transactions, [...store.dump<Transaction>(KEYS.transactions), row('typed', 'current', -1)]);

    await expect(undoImportRun(store, KEYS, 'run', ['one', 'typed'], NOW)).rejects.toThrow('Nothing was removed');

    expect(store.dump<Transaction>(KEYS.transactions)).toHaveLength(4);
    expect(await listTrash(store, KEYS, NOW)).toEqual([]);
  });

  it('says so when the import is not listed', async () => {
    await expect(listImportRunRows(store, KEYS, 'gone')).rejects.toThrow('no longer listed');
    await expect(undoImportRun(store, KEYS, 'gone', [], NOW)).rejects.toThrow('no longer listed');
  });
});
