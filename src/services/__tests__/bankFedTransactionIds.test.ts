/**
 * "Which of these rows did a bank deliver?" (owner, 3 Dec 2026), in the two
 * engines DataService holds.
 *
 * The cloud's answer is a query, and the query is what makes the review
 * surface's hint true: it must ask about the given ids only, only of the
 * signed-in owner's rows, and only for rows carrying the bank's own id. So
 * the client here is a REAL supabase-js client, pointed at a fetch that
 * records what PostgREST would have been asked; the URL is the evidence.
 *
 * The browser store (demo, signed-out) has no feed and names nothing.
 *
 * Every id below is invented.
 */

import { describe, it, expect, vi } from 'vitest';
import { createClient } from '@supabase/supabase-js';
import { createTransactionService } from '../api/transactionService';
import { createDataService } from '../api/dataService';
import type { Transaction } from '../../types';

const OWNER = '11111111-1111-4111-8111-111111111111';

interface Asked {
  url: URL;
}

/** A real client whose every request lands here, answered with `rows(url)`. */
const recordingClient = (rows: (url: URL) => Array<{ id: string }>, status = 200) => {
  const asked: Asked[] = [];
  const fetchImpl = vi.fn(async (input: RequestInfo | URL): Promise<Response> => {
    const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
    asked.push({ url });
    const body = status === 200
      ? JSON.stringify(rows(url))
      : JSON.stringify({ message: 'permission denied', code: '42501', details: null, hint: null });
    return new Response(body, { status, headers: { 'content-type': 'application/json' } });
  });
  const client = createClient('https://bank-fed.test.invalid', 'anon-key-for-tests', {
    global: { fetch: fetchImpl },
  });
  return { client, asked };
};

/** The ids an `id=in.(…)` filter names. */
const idsIn = (url: URL): string[] => {
  const raw = url.searchParams.get('id') ?? '';
  const match = /^in\.\((.*)\)$/.exec(raw);
  return match ? match[1].split(',').map(part => part.replace(/^"|"$/g, '')) : [];
};

const logger = { error: vi.fn(), warn: vi.fn() };

const cloudService = (client: ReturnType<typeof recordingClient>['client']) =>
  createTransactionService({
    isSupabaseConfigured: () => true,
    supabaseClient: client,
    logger,
  });

describe('TransactionService.getBankFedTransactionIds — the cloud query', () => {
  it('asks about exactly those ids, the owner’s rows, and only rows with a bank id', async () => {
    const { client, asked } = recordingClient(() => [{ id: 'txn-fed' }]);

    const fed = await cloudService(client).getBankFedTransactionIds(['txn-fed', 'txn-entered'], OWNER);

    expect(fed).toEqual(['txn-fed']);
    expect(asked).toHaveLength(1);
    const { url } = asked[0];
    expect(url.pathname).toBe('/rest/v1/transactions');
    expect(url.searchParams.get('select')).toBe('id');
    expect(url.searchParams.get('user_id')).toBe(`eq.${OWNER}`);
    expect(url.searchParams.get('external_transaction_id')).toBe('not.is.null');
    expect(idsIn(url)).toEqual(['txn-fed', 'txn-entered']);
  });

  it('asks in chunks of a hundred, once per id, and gathers every answer', async () => {
    const ids = Array.from({ length: 250 }, (_, index) => `txn-${String(index).padStart(3, '0')}`);
    // The table answers that every even-numbered row in the chunk is fed.
    const { client, asked } = recordingClient(url =>
      idsIn(url).filter(id => Number(id.slice(4)) % 2 === 0).map(id => ({ id }))
    );

    const fed = await cloudService(client).getBankFedTransactionIds([...ids, 'txn-000'], OWNER);

    expect(asked.map(({ url }) => idsIn(url).length)).toEqual([100, 100, 50]);
    expect(fed).toHaveLength(125);
    expect(new Set(fed).size).toBe(125);
  });

  it('asks nothing for an empty list', async () => {
    const { client, asked } = recordingClient(() => []);

    await expect(cloudService(client).getBankFedTransactionIds([], OWNER)).resolves.toEqual([]);
    expect(asked).toHaveLength(0);
  });

  it('rejects, and logs, when the database refuses', async () => {
    logger.error.mockClear();
    const { client } = recordingClient(() => [], 403);

    await expect(cloudService(client).getBankFedTransactionIds(['txn-fed'], OWNER)).rejects.toThrow();
    expect(logger.error).toHaveBeenCalled();
  });

  it('names nothing without a cloud: browser storage has no bank feed', async () => {
    const service = createTransactionService({ isSupabaseConfigured: () => false, logger });

    await expect(service.getBankFedTransactionIds(['txn-fed'], OWNER)).resolves.toEqual([]);
  });
});

describe('DataService.getBankFedTransactionIds — which engine answers', () => {
  const storage = {
    get: vi.fn(async (): Promise<Transaction[] | null> => null),
    set: vi.fn(async (): Promise<void> => undefined),
  };
  const userIdService = (databaseId: string | null) => ({
    ensureUserExists: vi.fn(),
    getCurrentDatabaseUserId: vi.fn(() => databaseId),
    getCurrentUserIds: vi.fn(() => ({ clerkId: null, databaseId })),
  });

  it('asks the cloud, as the signed-in owner', async () => {
    const { client, asked } = recordingClient(() => [{ id: 'txn-fed' }]);
    const service = createDataService({
      isSupabaseConfigured: () => true,
      transactionService: cloudService(client),
      userIdService: userIdService(OWNER),
      storageAdapter: storage,
      logger: { error: vi.fn(), warn: vi.fn(), log: vi.fn() },
    });

    await expect(service.getBankFedTransactionIds(['txn-fed', 'txn-entered'])).resolves.toEqual(['txn-fed']);
    expect(asked[0].url.searchParams.get('user_id')).toBe(`eq.${OWNER}`);
  });

  it('names nothing in the browser store (the demo, signed out), and asks no cloud', async () => {
    const { client, asked } = recordingClient(() => [{ id: 'txn-fed' }]);
    const service = createDataService({
      isSupabaseConfigured: () => false,
      transactionService: cloudService(client),
      userIdService: userIdService(null),
      storageAdapter: storage,
      logger: { error: vi.fn(), warn: vi.fn(), log: vi.fn() },
    });

    await expect(service.getBankFedTransactionIds(['txn-fed'])).resolves.toEqual([]);
    expect(asked).toHaveLength(0);
  });
});
