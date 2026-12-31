import { createClient } from '@supabase/supabase-js';

type Row = Record<string, unknown>;

/**
 * A real Supabase client over tables held in memory, whose answers stop at
 * `cap` rows without saying so, as the live service's do. Only paging is
 * honoured: filters and order are recorded in `asked`, not applied, so give it
 * the rows the read should find.
 */
export function cappedDatabase(tables: Readonly<Record<string, readonly Row[]>>, cap = 1000) {
  const asked: URL[] = [];
  const client = createClient('http://localhost:54321', 'invented-anon-key', {
    auth: { persistSession: false, autoRefreshToken: false },
    global: {
      fetch: async (input: RequestInfo | URL) => {
        const url = new URL(input instanceof Request ? input.url : String(input));
        asked.push(url);
        const rows = tables[url.pathname.split('/').at(-1) ?? ''] ?? [];
        const offset = Number(url.searchParams.get('offset') ?? 0);
        const limit = Math.min(Number(url.searchParams.get('limit') ?? cap), cap);
        return new Response(JSON.stringify(rows.slice(offset, offset + limit)), {
          status: 200,
          headers: { 'content-type': 'application/json' }
        });
      }
    }
  });
  return { client, asked };
}
