/**
 * The first-sign-in upload never sees the demo's sample.
 *
 * `loadLocalData` is the first step of "this browser holds a ledger and the
 * account is empty, so upload it". The storage adapter already keeps the
 * demo's ledger in memory and out of the real store; this is the same promise
 * made a second time at the one place where breaking it would write ten
 * invented years into a new customer's account.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const SAMPLE = [{ id: 'demo-account-current', name: 'Premier Current Account' }];

vi.mock('../storageAdapter', () => ({
  storageAdapter: { get: vi.fn(async () => SAMPLE) },
  STORAGE_KEYS: {
    ACCOUNTS: 'ledger_accounts',
    TRANSACTIONS: 'ledger_transactions',
    BUDGETS: 'ledger_budgets',
    GOALS: 'ledger_goals',
    CATEGORIES: 'ledger_categories',
  },
}));

import { AutoSyncService } from '../autoSyncService';
import { storageAdapter } from '../storageAdapter';

const at = (address: string): void => { window.history.replaceState({}, '', address); };

describe('the first-sign-in upload, in a demo session', () => {
  let service: AutoSyncService;

  beforeEach(() => {
    vi.clearAllMocks();
    service = new AutoSyncService({
      windowRef: { addEventListener: vi.fn(), removeEventListener: vi.fn() },
    });
  });

  afterEach(() => {
    service.stopSync();
    at('/');
  });

  it('finds nothing to upload, and does not ask the store', async () => {
    at('/dashboard?demo=true');

    const local = await service['loadLocalData']();

    expect(local).toEqual({ accounts: [], transactions: [], budgets: [], goals: [], categories: [] });
    expect(service['hasLocalData'](local)).toBe(false);
    expect(storageAdapter.get).not.toHaveBeenCalled();
  });

  it('reads this browser’s ledger as it always did outside a demo', async () => {
    at('/dashboard');

    const local = await service['loadLocalData']();

    expect(local.accounts).toEqual(SAMPLE);
    expect(service['hasLocalData'](local)).toBe(true);
  });
});
