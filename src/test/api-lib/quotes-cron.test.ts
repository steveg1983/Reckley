/** The overnight price job: what it writes, what it leaves alone. Every symbol and id is invented. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { VercelRequest, VercelResponse } from '@vercel/node';
import handler from '../../../api/cron/quotes';

type Row = Record<string, unknown>;
const db = vi.hoisted(() => ({
  held: [] as Row[],
  byHand: [] as Row[],
  updated: [] as Row[],
  updates: [] as Array<{ values: Row; filters: unknown[][] }>,
  filed: [] as Row[],
  asked: [] as string[],
  lastKnown: new Map<string, readonly string[]>()
}));

vi.mock('../../../api/_lib/env.js', () => ({ getRequiredEnv: () => 'cron-test' }));
vi.mock('../../../api/_lib/sentry.js', () => ({ captureServerError: vi.fn(), withSentry: (h: unknown) => h }));
vi.mock('../../../api/_lib/quotes.js', async (original) => ({
  ...await original<typeof import('../../../api/_lib/quotes')>(),
  fetchQuotes: async (symbols: string[], _fetch: unknown, lastKnown: Map<string, readonly string[]>) => {
    db.lastKnown = lastKnown;
    db.asked.push(...symbols);
    return symbols.map((symbol) => symbol === 'GONE'
      ? { symbol, error: 'refused' }
      : { symbol, price: '12.5', currency: 'EUR', asOf: '2026-03-02T16:30:00.000Z' });
  }
}));
vi.mock('../../../api/_lib/supabase.js', () => ({
  getServiceRoleSupabase: () => ({
    from: (table: string) => ({
      select: () => {
        const answer = { data: table === 'investments' ? db.held : db.byHand, error: null };
        const chain = { eq: () => chain, order: () => chain, range: async () => answer, then: (done: (a: typeof answer) => void) => done(answer) };
        return chain;
      },
      update: (values: Row) => {
        const filters: unknown[][] = [];
        db.updates.push({ values, filters });
        const chain = {
          eq: (...args: unknown[]) => { filters.push(['eq', ...args]); return chain; },
          or: (...args: unknown[]) => { filters.push(['or', ...args]); return chain; },
          not: (...args: unknown[]) => { filters.push(['not', ...args]); return chain; },
          select: async () => ({ data: db.updated, error: null })
        };
        return chain;
      },
      upsert: async (rows: Row[]) => { db.filed.push(...rows); return { error: null }; }
    })
  })
}));

const run = async (query: Record<string, string> = {}): Promise<unknown> => {
  let body: unknown;
  const res = { status: () => res, json: (value: unknown) => { body = value; return res; } };
  await handler(
    { headers: { authorization: 'Bearer cron-test' }, query } as Partial<VercelRequest> as VercelRequest,
    res as Partial<VercelResponse> as VercelResponse
  );
  return body;
};

beforeEach(() => {
  vi.useRealTimers();
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-03-03T05:20:00Z'));
  db.held = [{ symbol: 'ABC.AS', last_updated: null }];
  db.byHand = [];
  db.updated = [{ id: 'h1', user_id: 'u1', currency: 'EUR' }, { id: 'h2', user_id: 'u1', currency: 'EUR' }, { id: 'h3', user_id: 'u2', currency: 'EUR' }];
  db.updates = [];
  db.filed = [];
  db.asked = [];
});
afterEach(() => { vi.useRealTimers(); });

describe('the overnight price job', () => {
  it('files the price under its own day, once for each person', async () => {
    expect(await run()).toMatchObject({ priced: 1, rowsUpdated: 3, filed: 2 });
    expect(db.filed).toEqual(['u1', 'u2'].map((user_id) => (
      { user_id, symbol: 'ABC.AS', price_date: '2026-03-02', price: '12.5', currency: 'EUR', source: 'quote' }
    )));
  });

  it('never puts an older price over a newer one, or over a price set by hand that day', async () => {
    db.byHand = [{ user_id: 'u9' }];
    await run();
    expect(db.updates[0].filters).toEqual([
      ['eq', 'symbol', 'ABC.AS'],
      ['or', 'last_updated.is.null,last_updated.lte."2026-03-02T16:30:00.000Z"'],
      ['not', 'user_id', 'in', '(u9)']
    ]);
  });

  it('asks a later run only for what has no price from yesterday or since', async () => {
    db.held = [
      { symbol: 'DONE', last_updated: '2026-03-02T16:30:00+00:00' },
      { symbol: 'LATE.TO', last_updated: '2026-03-01T23:59:00+00:00' },
      { symbol: 'NEVER.CO', last_updated: null },
      { symbol: 'GONE', last_updated: '2026-02-20T16:30:00+00:00' }
    ];
    expect(await run({ missed: '1' })).toMatchObject({ priced: 2, failed: 1 });
    expect(db.asked).toEqual(['LATE.TO', 'NEVER.CO', 'GONE']);
  });

  it('hands over what every holder last had a fund priced at, and nothing about shares', async () => {
    db.held = [
      { symbol: '0P0000AAAA.L', last_updated: null, current_price: 2.5 },
      { symbol: '0P0000AAAA.L', last_updated: null, current_price: '2.6' },
      { symbol: '0P0000BBBB.L', last_updated: null, current_price: null },
      { symbol: 'ABC.AS', last_updated: null, current_price: '9' }
    ];
    await run();
    expect([...db.lastKnown]).toEqual([['0P0000AAAA.L', ['2.5', '2.6']]]);
  });
});
