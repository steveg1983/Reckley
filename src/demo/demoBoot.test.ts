/**
 * The demo, from the seed to the app's own boot read, with nothing stubbed
 * between them: the real seeding, the real storage adapter and the real data
 * service a signed-out session uses.
 *
 * The parts are tested where they live. This is the join: that what the seed
 * writes is what the boot reads, in the shapes the app runs on, and that
 * getting it there left the browser's own storage as it was found.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { DataService } from '../services/api/dataService';
import { storageAdapter, STORAGE_KEYS } from '../services/storageAdapter';
import { initializeDemoData } from '../utils/demoSeed';
import { __endDemoSession } from '../utils/runtimeMode';
import type { BootSnapshot } from '../services/port/dataPort';

describe('a demo session, seeded and booted', () => {
  let snapshot: BootSnapshot;
  let setLocal: ReturnType<typeof vi.spyOn>;

  beforeAll(async () => {
    window.localStorage.clear();
    setLocal = vi.spyOn(Storage.prototype, 'setItem');
    window.history.replaceState({}, '', '/dashboard?demo=true');
    await initializeDemoData();
    snapshot = await DataService.loadBoot();
  });

  afterAll(() => {
    setLocal.mockRestore();
    window.history.replaceState({}, '', '/');
  });

  it('boots the eight accounts, with balances the app can add up', () => {
    expect(snapshot.accounts).toHaveLength(8);
    const netWorth = snapshot.accounts.reduce((sum, a) => sum + Math.round(a.balance * 100), 0) / 100;
    expect(netWorth).toBeGreaterThan(500_000);
    expect(snapshot.accounts.find(a => a.type === 'mortgage')?.balance).toBeLessThan(0);
  });

  it('boots the register with real dates and the starter categories', () => {
    expect(snapshot.transactions.length).toBeGreaterThan(1000);
    expect(snapshot.transactions.every(t => t.date instanceof Date && !Number.isNaN(t.date.getTime()))).toBe(true);
    expect(snapshot.categories.some(c => c.id === 'transfer-in')).toBe(true);
    expect(snapshot.budgets).toHaveLength(6);
  });

  it('keeps a visitor’s change for as long as the page lives', async () => {
    const before = snapshot.transactions.length;
    const current = snapshot.accounts.find(a => a.type === 'current');
    if (!current) throw new Error('no current account in the demo');

    await DataService.createTransaction({
      date: new Date(),
      amount: -4.2,
      description: 'A coffee the visitor added',
      category: '',
      accountId: current.id,
      type: 'expense',
    });

    // The boot effect runs again (it does, whenever Clerk's user settles) and
    // must not seed over what the visitor did.
    await initializeDemoData();
    const again = await DataService.loadBoot();
    expect(again.transactions).toHaveLength(before + 1);
    expect(again.transactions.some(t => t.description === 'A coffee the visitor added')).toBe(true);
  });

  it('leaves nothing in the browser’s own storage', async () => {
    expect(setLocal).not.toHaveBeenCalled();
    expect(window.localStorage.length).toBe(0);

    // Outside the demo the adapter answers from the real store, which was
    // never written: there is no ledger there for a later sign-in to upload.
    window.history.replaceState({}, '', '/dashboard');
    __endDemoSession();
    expect(await storageAdapter.get(STORAGE_KEYS.ACCOUNTS)).toBeNull();
    expect(await storageAdapter.get(STORAGE_KEYS.TRANSACTIONS)).toBeNull();
  });
});
