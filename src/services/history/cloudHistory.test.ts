/**
 * What the cloud is asked for. The answer's shape is the contract suite's;
 * this holds the request, because a filter the database reads differently
 * fails quietly: it answers, with the wrong entries. All data is invented.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const db = vi.hoisted(() => {
  const calls: Array<[string, ...unknown[]]> = [];
  const state: { data: unknown[] | null; error: { message: string } | null } = { data: [], error: null };
  const request: Record<string, unknown> = {
    then: (done: (answer: unknown) => unknown) => Promise.resolve({ data: state.data, error: state.error }).then(done)
  };
  for (const name of ['select', 'eq', 'gte', 'lt', 'lte', 'or', 'order', 'limit']) {
    request[name] = (...args: unknown[]) => {
      calls.push([name, ...args]);
      return request;
    };
  }
  return { calls, state, from: () => request };
});
vi.mock('../api/supabaseClient', () => ({ supabase: { from: db.from }, isSupabaseConfigured: () => true }));

import { listLedgerHistory } from './cloudHistory';

const stored = (id: string, extra: Record<string, unknown> = {}): Record<string, unknown> => ({
  id,
  entity: 'category',
  action: 'update',
  before_data: { name: 'Food' },
  after_data: { name: 'Groceries' },
  created_at: '2026-12-01T10:00:00.123456+00:00',
  ...extra
});
const asked = (name: string): unknown[][] => db.calls.filter(call => call[0] === name).map(call => call.slice(1));

beforeEach(() => {
  db.calls.length = 0;
  db.state.data = [];
  db.state.error = null;
});

describe('the record of changes, from the cloud', () => {
  it('asks for one more than a page, and leads to the older ones by moment and id', async () => {
    db.state.data = [stored('c'), stored('b'), stored('a')];
    const page = await listLedgerHistory('owner', { limit: 2 });

    expect(asked('limit')).toEqual([[3]]);
    expect(asked('eq')).toEqual([['user_id', 'owner']]);
    expect(page.entries.map(entry => entry.id)).toEqual(['c', 'b']);
    // Microseconds and all: a bulk edit's entries differ in nothing else.
    expect(page.next).toBe('2026-12-01T10:00:00.123456+00:00|b');

    db.calls.length = 0;
    db.state.data = [stored('a')];
    const older = await listLedgerHistory('owner', { limit: 2, after: page.next ?? '' });
    expect(asked('lte')).toEqual([['created_at', '2026-12-01T10:00:00.123456+00:00']]);
    expect(asked('or')).toEqual([[
      'created_at.lt."2026-12-01T10:00:00.123456+00:00",and(created_at.eq."2026-12-01T10:00:00.123456+00:00",id.lt."b")'
    ]]);
    expect(older.next).toBeNull();
  });

  it('searches for the characters typed, whatever they are', async () => {
    await listLedgerHistory('owner', { limit: 2, search: ' 5% "off", (a_b) ' });
    const pattern = '"%5\\\\% \\"off\\", (a\\\\_b)%"';
    expect(asked('or')).toEqual([[
      ['after_data->>description', 'before_data->>description', 'after_data->>name', 'before_data->>name']
        .map(column => `${column}.ilike.${pattern}`)
        .join(',')
    ]]);
  });

  it('keeps an entry whose details it cannot read, and says a failed read in words', async () => {
    db.state.data = [stored('x', { entity: 'transaction', before_data: { odd: true }, after_data: null })];
    const page = await listLedgerHistory('owner', { limit: 2 });
    expect(page.entries[0].subject).toEqual({ kind: 'transaction', before: null, after: null });

    db.state.error = { message: 'canceling statement due to statement timeout' };
    await expect(listLedgerHistory('owner', { limit: 2 })).rejects.toThrow('The record of changes could not be read.');
  });
});
