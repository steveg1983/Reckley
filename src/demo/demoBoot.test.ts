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

  it('answers the portfolio screens through the same data layer an account uses', async () => {
    const investmentAccounts = new Set(snapshot.accounts.filter(a => a.type === 'investment').map(a => a.id));
    const holdings = await DataService.listInvestments();
    expect(holdings).toHaveLength(11);
    expect(holdings.every(h => h.accountId !== null && investmentAccounts.has(h.accountId))).toBe(true);
    expect(holdings.every(h => h.marketValue !== null && h.marketValue.greaterThan(h.costBasis))).toBe(true);

    const events = await DataService.listAllInvestmentEvents();
    expect(events.length).toBeGreaterThan(200);
    const prices = await DataService.listAllInvestmentPrices();
    expect(new Set(prices.map(p => p.symbol)).size).toBe(11);

    const [first] = holdings;
    if (!first || first.accountId === null) throw new Error('no holding in the demo');
    expect((await DataService.listInvestmentEvents(first.accountId)).length).toBeGreaterThan(0);
    expect((await DataService.listInvestmentPrices(first.symbol)).length).toBeGreaterThan(30);
  });

  it('keeps a visitor’s trade and typed price, which a signed-out browser is refused', async () => {
    const [first] = await DataService.listInvestments();
    if (!first || first.accountId === null) throw new Error('no holding in the demo');
    const before = (await DataService.listInvestmentEvents(first.accountId)).length;

    await DataService.recordInvestmentEvent({
      accountId: first.accountId, symbol: first.symbol, securityName: first.name, date: '2026-11-20',
      kind: 'buy', quantity: '1', price: '2', fees: null, amount: '2', currency: 'GBP',
    });
    await DataService.updateInvestment(first.id, { quantity: first.quantity.plus(1) });

    expect(await DataService.listInvestmentEvents(first.accountId)).toHaveLength(before + 1);
    const again = (await DataService.listInvestments()).find(h => h.id === first.id);
    expect(again?.quantity.toString()).toBe(first.quantity.plus(1).toString());

    // A second boot effect must not seed over it, as with the register.
    await initializeDemoData();
    expect(await DataService.listInvestmentEvents(first.accountId)).toHaveLength(before + 1);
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

  it('answers a signed-out browser outside the demo as it always did: no holdings, and no writes', async () => {
    // The page above is no longer a demo. Its holdings are still in memory,
    // and must not be what an ordinary signed-out browser is shown.
    expect(await DataService.listInvestments()).toEqual([]);
    expect(await DataService.listAllInvestmentEvents()).toEqual([]);
    expect(await DataService.listAllInvestmentPrices()).toEqual([]);
    await expect(DataService.recordInvestmentPrice(
      { symbol: 'HLUK100', date: '2026-12-01', price: '1', currency: 'GBP' },
    )).rejects.toThrow('Sign in to save holdings.');
  });
});
