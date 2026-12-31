import { describe, expect, it, vi } from 'vitest';
import { PAGE_ROWS, readEveryPage } from '../everyPage';

/** A store that, like Supabase, never answers with more than a page and never says so. */
const storeOf = (count: number) => {
  const all = Array.from({ length: count }, (_, i) => i);
  return vi.fn(async (from: number, to: number) => ({ data: all.slice(from, to + 1).slice(0, PAGE_ROWS), error: null }));
};

describe('reading past the cap on one request', () => {
  it('brings every row, the last ones included', async () => {
    const page = storeOf(2 * PAGE_ROWS + 5);
    const { rows } = await readEveryPage(page);
    expect(rows).toHaveLength(2 * PAGE_ROWS + 5);
    expect(rows.at(-1)).toBe(2 * PAGE_ROWS + 4);
    expect(page).toHaveBeenCalledTimes(3);
  });

  it('ends when the last page is exactly full', async () => {
    const { rows } = await readEveryPage(storeOf(PAGE_ROWS));
    expect(rows).toHaveLength(PAGE_ROWS);
  });

  it('answers a later page that failed as a failure, never as part of the list', async () => {
    const page = vi.fn(async (from: number) => from === 0
      ? { data: Array.from({ length: PAGE_ROWS }, (_, i) => i), error: null }
      : { data: null, error: { message: 'offline' } });
    expect(await readEveryPage(page)).toEqual({ rows: [], error: { message: 'offline' } });
  });
});
