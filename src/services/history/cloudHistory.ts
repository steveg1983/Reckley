/**
 * The ledger's record of changes, read from the cloud.
 *
 * `financial_audit_log` is written by the database itself, inside each change
 * (20260610150000, 20260902120000), and a browser may read its own rows and
 * write none. One account can hold a hundred thousand entries, so this reads
 * a page at a time and asks the database to do the narrowing.
 *
 * Pages are cut by (moment, id), never by offset: a bulk edit writes hundreds
 * of entries at one moment, and entries arriving while somebody reads would
 * shift every offset after them.
 */
import { supabase } from '../api/supabaseClient';
import { transactionFromDbRow } from '../api/transactionService';
import type { LedgerHistoryPage, LedgerHistoryQuery } from '../../types/ledgerHistory';
import { historyEntryFrom } from './historyEntry';

const READ_FAILED = 'The record of changes could not be read. Check the connection and try again.';

/** A value inside PostgREST's `or=(…)`, where a comma or a bracket would end it. */
const quoted = (value: string): string => `"${value.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;

/** The words as typed, anywhere in the text: `%` and `_` are characters here, not wildcards. */
const containing = (words: string): string => quoted(`%${words.replace(/[\\%_]/g, '\\$&')}%`);

const SEARCHED = ['after_data->>description', 'before_data->>description', 'after_data->>name', 'before_data->>name'];

/** The database's own timestamp text is kept: a Date would drop its microseconds. */
const cursorOf = (row: { created_at: unknown; id: unknown }): string => `${String(row.created_at)}|${String(row.id)}`;

export async function listLedgerHistory(owner: string, query: LedgerHistoryQuery): Promise<LedgerHistoryPage> {
  if (!supabase) throw new Error('Not connected, so the record of changes could not be read.');

  let request = supabase
    .from('financial_audit_log')
    .select('id, entity, action, before_data, after_data, created_at')
    .eq('user_id', owner);
  if (query.kind) request = request.eq('entity', query.kind);
  if (query.action) request = request.eq('action', query.action);
  if (query.from) request = request.gte('created_at', query.from.toISOString());
  if (query.until) request = request.lt('created_at', query.until.toISOString());
  const words = query.search?.trim() ?? '';
  if (words !== '') {
    const pattern = containing(words);
    request = request.or(SEARCHED.map(column => `${column}.ilike.${pattern}`).join(','));
  }
  if (query.after) {
    const [moment, id] = query.after.split('|');
    // The first bound is implied by the second, and is what lets the database
    // start at the right place in its index.
    request = request
      .lte('created_at', moment)
      .or(`created_at.lt.${quoted(moment)},and(created_at.eq.${quoted(moment)},id.lt.${quoted(id)})`);
  }

  // One more than asked for says whether there is an older page.
  const { data, error } = await request
    .order('created_at', { ascending: false })
    .order('id', { ascending: false })
    .limit(query.limit + 1);
  if (error) throw new Error(READ_FAILED);

  const rows = (data ?? []).slice(0, query.limit);
  const last = rows.at(-1);
  return {
    recorded: true,
    entries: rows.flatMap(row => historyEntryFrom(row, transactionFromDbRow) ?? []),
    next: last && (data ?? []).length > query.limit ? cursorOf(last) : null
  };
}
