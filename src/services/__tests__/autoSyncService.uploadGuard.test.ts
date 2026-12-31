/**
 * What this browser holds goes up into the account ONLY when the account is
 * known to be empty. A check that failed used to answer "empty", and a ledger
 * with its own accounts was given a second copy of the browser's.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const mocks = vi.hoisted(() => ({
  answer: { data: [] as Array<{ id: string }> | null, error: null as { message: string } | null },
  databaseId: 'db-user' as string | null,
  insert: vi.fn(async () => ({ error: null })),
}));

vi.mock('../../lib/supabase', () => ({
  supabase: {
    from: () => ({
      select: () => ({ eq: () => ({ limit: async () => mocks.answer }) }),
      insert: mocks.insert,
    }),
  },
}));

vi.mock('../userIdService', () => ({
  userIdService: {
    getDatabaseUserId: async () => mocks.databaseId,
    ensureUserExists: async () => 'db-user',
  },
}));

vi.mock('../storageAdapter', () => ({
  STORAGE_KEYS: { ACCOUNTS: 'accounts', TRANSACTIONS: 'transactions', BUDGETS: 'budgets', GOALS: 'goals', CATEGORIES: 'categories' },
  storageAdapter: {
    get: async (key: string) => (key === 'accounts'
      ? [{ id: 'local-1', name: 'Synthetic Current', type: 'current', balance: 10, currency: 'GBP' }]
      : []),
  },
}));

import { AutoSyncService } from '../autoSyncService';

const boot = async (): Promise<void> => {
  const service = new AutoSyncService({
    storage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
    windowRef: {},
    logger: { log: () => {}, warn: () => {}, error: () => {} },
  });
  await service.initialize('clerk-user');
  service.destroy();
};

describe('uploading this browser\'s ledger at sign-in', () => {
  beforeEach(() => {
    mocks.insert.mockClear();
    mocks.answer = { data: [], error: null };
    mocks.databaseId = 'db-user';
  });

  it('happens when the account is known to be empty', async () => {
    await boot();
    expect(mocks.insert).toHaveBeenCalledTimes(1);
  });

  it('does not happen when the account already has accounts', async () => {
    mocks.answer = { data: [{ id: 'cloud-1' }], error: null };
    await boot();
    expect(mocks.insert).not.toHaveBeenCalled();
  });

  it('does not happen when the account could not be read', async () => {
    mocks.answer = { data: null, error: { message: 'offline' } };
    await boot();
    expect(mocks.insert).not.toHaveBeenCalled();
  });

  it('does not happen when the person could not be looked up', async () => {
    mocks.databaseId = null;
    await boot();
    expect(mocks.insert).not.toHaveBeenCalled();
  });
});
