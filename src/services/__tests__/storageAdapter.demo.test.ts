/**
 * The demo's ledger never reaches the browser's own stores.
 *
 * This is the wall the public demo stands on. `autoSyncService` uploads
 * whatever ledger it finds in this adapter into the first empty account that
 * signs in on the browser, so a sample written to the real store would become
 * a new customer's opening balance. These tests hold the adapter to "memory,
 * and only memory, for exactly as long as the address says demo".
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SecureStorageAdapter } from '../storageAdapter';
import { encryptedStorage } from '../encryptedStorageService';
import { __endDemoSession } from '../../utils/runtimeMode';

vi.mock('../encryptedStorageService', () => {
  const resolved = (): ReturnType<typeof vi.fn> => vi.fn().mockResolvedValue(undefined);
  return {
    encryptedStorage: {
      migrateFromLocalStorage: resolved(),
      getItem: vi.fn().mockResolvedValue(null),
      setItem: resolved(),
      setItems: resolved(),
      removeItem: resolved(),
      clear: resolved(),
      cleanupExpiredData: resolved(),
      exportData: vi.fn().mockResolvedValue({ real: 'store' }),
      importData: resolved(),
      getStorageInfo: vi.fn().mockResolvedValue({ usage: 0, quota: 100, percentUsed: 0 }),
    },
    STORAGE_KEYS: { ACCOUNTS: 'ledger_accounts', TRANSACTIONS: 'ledger_transactions' },
  };
});

vi.mock('../indexedDBService', () => ({
  indexedDBService: { init: vi.fn().mockResolvedValue(undefined), cleanCache: vi.fn().mockResolvedValue(undefined) },
}));

const at = (address: string): void => { window.history.replaceState({}, '', address); };
const real = vi.mocked(encryptedStorage);
const realStoreCalls = (): number =>
  real.getItem.mock.calls.length + real.setItem.mock.calls.length + real.setItems.mock.calls.length
  + real.removeItem.mock.calls.length + real.clear.mock.calls.length
  + real.exportData.mock.calls.length + real.importData.mock.calls.length;

describe('the storage adapter in a demo session', () => {
  let adapter: SecureStorageAdapter;
  let setLocal: ReturnType<typeof vi.spyOn>;

  beforeEach(async () => {
    vi.clearAllMocks();
    window.localStorage.clear();
    setLocal = vi.spyOn(Storage.prototype, 'setItem');
    adapter = new SecureStorageAdapter();
    // One page has one demo ledger, whichever adapter asks: leaving the demo
    // is what empties it, so each test starts from an address that is not one.
    at('/');
    await adapter.get('anything');
    vi.clearAllMocks();
    at('/dashboard?demo=true');
  });

  afterEach(() => {
    setLocal.mockRestore();
    at('/');
  });

  it('keeps what it is given and hands it back, without touching the real store', async () => {
    await adapter.set('ledger_accounts', [{ id: 'demo-account-current', balance: 12.34 }]);
    await adapter.setMany([
      { key: 'ledger_transactions', value: [{ id: 't1' }] },
      { key: 'ledger_budgets', value: [] },
    ]);

    expect(await adapter.get('ledger_accounts')).toEqual([{ id: 'demo-account-current', balance: 12.34 }]);
    expect(await adapter.get('ledger_transactions')).toEqual([{ id: 't1' }]);
    expect(await adapter.get('ledger_never_written')).toBeNull();

    await adapter.remove('ledger_transactions');
    expect(await adapter.get('ledger_transactions')).toBeNull();

    expect(realStoreCalls()).toBe(0);
    expect(setLocal).not.toHaveBeenCalled();
    expect(window.localStorage.length).toBe(0);
  });

  it('hands a record back as storage would: a copy, with dates as their strings', async () => {
    const written = { id: 't1', date: new Date('2026-11-30T12:00:00Z'), tags: ['a'] };
    await adapter.set('ledger_transactions', [written]);

    const read = await adapter.get<Array<{ id: string; date: string; tags: string[] }>>('ledger_transactions');
    expect(read).toEqual([{ id: 't1', date: '2026-11-30T12:00:00.000Z', tags: ['a'] }]);

    // Changing what was read must not change what is held.
    read?.[0]?.tags.push('b');
    expect((await adapter.get<Array<{ tags: string[] }>>('ledger_transactions'))?.[0]?.tags).toEqual(['a']);
  });

  it('clears and exports its own contents, never the real store’s', async () => {
    await adapter.set('ledger_accounts', [{ id: 'a' }]);
    expect(await adapter.exportData()).toEqual({ ledger_accounts: [{ id: 'a' }] });

    await adapter.importData({ ledger_goals: [{ id: 'g' }] });
    expect(await adapter.get('ledger_goals')).toEqual([{ id: 'g' }]);

    await adapter.clear();
    expect(await adapter.get('ledger_accounts')).toBeNull();
    expect(realStoreCalls()).toBe(0);
  });

  it('keeps the sample when a link inside the app drops the flag from the address', async () => {
    await adapter.set('ledger_accounts', [{ id: 'demo-account-current' }]);

    // The phone's bottom bar links to `/accounts`, bare. The page is still the
    // demo it began as (utils/runtimeMode), and its ledger is still here.
    at('/accounts');
    expect(await adapter.get('ledger_accounts')).toEqual([{ id: 'demo-account-current' }]);
    expect(realStoreCalls()).toBe(0);
  });

  it('has let the sample go once the page that held it has', async () => {
    await adapter.set('ledger_accounts', [{ id: 'demo-account-current' }]);

    // Leaving is a page load. It takes the module's memory with it in a
    // browser; here the session is ended by hand and the adapter asked again.
    at('/dashboard');
    __endDemoSession();
    expect(await adapter.get('ledger_accounts')).toBeNull();
    expect(real.getItem).toHaveBeenCalledWith('ledger_accounts');

    // And a later demo starts empty, not with the old sample.
    at('/dashboard?demo=true');
    expect(await adapter.get('ledger_accounts')).toBeNull();
  });

  it('writes to the real store as it always did outside a demo', async () => {
    at('/dashboard');
    await adapter.set('ledger_accounts', [{ id: 'mine' }]);

    expect(real.setItem).toHaveBeenCalledTimes(1);
    expect(real.setItem.mock.calls[0]?.[0]).toBe('ledger_accounts');
  });
});
