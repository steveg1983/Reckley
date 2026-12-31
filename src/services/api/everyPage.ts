/** Supabase answers with at most this many rows, however many were asked for, and does not say it stopped. */
export const PAGE_ROWS = 1000;

interface Answer<Row, Failure> {
  data: Row[] | null;
  error: Failure | null;
}

/**
 * Every row of a read that can pass the cap.
 *
 * `page` must ask for rows `from` to `to` in an order with no ties (end it on
 * a unique column), or a row can fall between two pages. The first page that
 * fails ends the read with its error: part of a list is never answered as all.
 */
export async function readEveryPage<Row, Failure>(
  page: (from: number, to: number) => PromiseLike<Answer<Row, Failure>>
): Promise<{ rows: Row[]; error: Failure | null }> {
  const rows: Row[] = [];
  for (let from = 0; ; from += PAGE_ROWS) {
    const { data, error } = await page(from, from + PAGE_ROWS - 1);
    if (error) return { rows: [], error };
    const got = data ?? [];
    rows.push(...got);
    if (got.length < PAGE_ROWS) return { rows, error: null };
  }
}
