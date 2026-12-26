import { beforeEach, describe, expect, it, vi } from 'vitest';

const storedValues = new Map<string, unknown>();

// storageAdapter is where the app READS its local collections from, so the
// seed has to go through it. These stubs stand in for that store.
vi.mock('../services/storageAdapter', () => ({
  storageAdapter: {
    get: vi.fn(async (key: string) => storedValues.get(key) ?? null),
    set: vi.fn(async (key: string, value: unknown) => {
      storedValues.set(key, value);
    }),
    setMany: vi.fn(async (entries: ReadonlyArray<{ key: string; value: unknown }>) => {
      for (const { key, value } of entries) storedValues.set(key, value);
    })
  },
  STORAGE_KEYS: {
    ACCOUNTS: 'ledger_accounts',
    TRANSACTIONS: 'ledger_transactions',
    BUDGETS: 'ledger_budgets',
    GOALS: 'ledger_goals',
    CATEGORIES: 'ledger_categories',
    RECURRING: 'ledger_recurring'
  }
}));

import { demoAccounts } from './demoData';
import { isDemoMode } from './demoMode';
import { isDemoModeRuntimeAllowed } from './runtimeMode';
// The seeding moved to its own module when the sample DATA stopped being
// allowed to drag the browser store into a desktop bundle. See demoData.ts.
import { initializeDemoData } from './demoSeed';
import { storageAdapter } from '../services/storageAdapter';

const env = import.meta.env as Record<string, string | boolean | undefined>;
const originalMode = env.MODE;
const originalDev = env.DEV;
const originalProd = env.PROD;
const originalLocation = window.location.pathname + window.location.search;

const enterDemoMode = (): void => {
  env.MODE = 'test';
  env.DEV = true;
  env.PROD = false;
  window.history.replaceState({}, '', '/dashboard?demo=true');
};

describe('demoData runtime gating', () => {
  beforeEach(() => {
    env.MODE = originalMode;
    env.DEV = originalDev;
    env.PROD = originalProd;
    window.localStorage.clear();
    window.history.replaceState({}, '', originalLocation);
    storedValues.clear();
    vi.clearAllMocks();
  });

  it('allows demo mode in test/development runtime when query flag is present', () => {
    enterDemoMode();

    expect(isDemoMode()).toBe(true);
  });

  it('allows the demo in a production runtime: it is the public demo', () => {
    env.MODE = 'production';
    env.DEV = false;
    env.PROD = true;
    window.history.replaceState({}, '', '/dashboard?demo=true');

    expect(isDemoMode()).toBe(true);
  });

  it('seeds nothing at an address that does not ask for the demo, in any runtime', async () => {
    for (const production of [true, false]) {
      env.MODE = production ? 'production' : 'test';
      env.DEV = !production;
      env.PROD = production;
      window.history.replaceState({}, '', '/dashboard');

      await initializeDemoData();
    }

    expect(storageAdapter.setMany).not.toHaveBeenCalled();
    expect(storageAdapter.set).not.toHaveBeenCalled();
  });
});

describe('initializeDemoData seeding', () => {
  beforeEach(() => {
    window.localStorage.clear();
    storedValues.clear();
    vi.clearAllMocks();
    enterDemoMode();
  });

  const names = (key: string): string[] =>
    (storedValues.get(key) as Array<{ name: string }>).map(row => row.name);

  it('seeds the showcase ledger through the storage the app reads from', async () => {
    await initializeDemoData();

    // The ledger the landing page's screenshots are taken of, not the five
    // dollar accounts this used to write.
    expect(names('ledger_accounts')).toEqual([
      'Premier Current Account',
      'Instant Access Saver',
      'Platinum Cashback Card',
      'Rewards Visa',
      'Personal Pension — SIPP',
      'Stocks & Shares ISA',
      'Home — 14 Orchard Lane',
      'Mortgage — 14 Orchard Lane',
    ]);
    // Thousands, however far into the ten years the clock this runs under is:
    // the ledger ends on the day it is built for.
    expect((storedValues.get('ledger_transactions') as unknown[]).length).toBeGreaterThan(1000);
    expect((storedValues.get('ledger_categories') as unknown[]).length).toBeGreaterThan(50);
    expect(storedValues.get('ledger_budgets')).toHaveLength(6);
    expect(storedValues.get('ledger_goals')).toEqual([]);
  });

  it('writes nothing to the browser’s own storage', async () => {
    // The flag this used to leave in localStorage was read by nothing, and a
    // demo that leaves anything behind is the thing the memory store is for.
    await initializeDemoData();

    expect(window.localStorage.length).toBe(0);
  });

  it('re-seeds when storage holds an empty account list', async () => {
    // The dead state this fixes: something (Clear All Data) left an empty
    // array behind, which used to shadow the seed forever.
    storedValues.set('ledger_accounts', []);

    await initializeDemoData();

    expect(names('ledger_accounts')).toHaveLength(8);
  });

  it('leaves an existing demo session alone', async () => {
    storedValues.set('ledger_accounts', [{ id: 'edited-by-the-visitor' }]);

    await initializeDemoData();

    expect(storedValues.get('ledger_accounts')).toEqual([{ id: 'edited-by-the-visitor' }]);
    expect(storageAdapter.setMany).not.toHaveBeenCalled();
  });

  it('gives every demo account a stable id, so reloading keeps the same accounts', () => {
    // Generated ids changed on every page load, which quietly orphaned
    // anything keyed by account id (archive overrides, saved balances, links).
    expect(demoAccounts.map(account => account.id)).toEqual([
      'demo-account-checking',
      'demo-account-savings',
      'demo-account-investment',
      'demo-account-credit'
    ]);
  });
});

describe('isDemoModeRuntimeAllowed', () => {
  it('returns true for production env', () => {
    expect(isDemoModeRuntimeAllowed({ MODE: 'production', DEV: false, PROD: true })).toBe(true);
  });

  it('returns true for development env', () => {
    expect(isDemoModeRuntimeAllowed({ MODE: 'development', DEV: true, PROD: false })).toBe(true);
  });

  it('returns true for test env', () => {
    expect(isDemoModeRuntimeAllowed({ MODE: 'test', DEV: false, PROD: false })).toBe(true);
  });
});
