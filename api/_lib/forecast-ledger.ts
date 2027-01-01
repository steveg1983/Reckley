import type { SupabaseClient } from '@supabase/supabase-js';
import { describeSupabaseFailure } from './supabase-failure.js';
import { expectedItemFromRow, expectedSayFromRow } from '../../src/services/expectedPlans/rows.js';
import { pendingFromColumns } from '../../src/services/banking/pendingAtBank.js';
import type { ExpectedSourceTransaction } from '../../src/utils/expectedItems.js';
import type { ExpectedPlanItem, ExpectedSay, TransactionOrigin } from '../../src/types/index.js';
import { readAllPages } from './mcp/paging.js';

/**
 * WHAT A FORECAST IS BUILT FROM, read once for the two that ask on the server:
 * the phone's forecast warning (forecast-push.ts) and Claude's tools
 * (mcp/forecastTools.ts). One reader, so they cannot forecast from different
 * ledgers.
 */

/** Everything one person's forecast is built from. */
export interface ForecastLedger {
  transactions: ExpectedSourceTransaction[];
  confirmedKeys: ReadonlySet<string>;
  handMade: ExpectedPlanItem[];
  says: ExpectedSay[];
  /** The bank's pending total per account, where it reports one. */
  pendingTotals: ReadonlyMap<string, number>;
}

export const num = (value: unknown): number | null => {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
};

export const text = (value: unknown): string | null => (typeof value === 'string' && value !== '' ? value : null);

const originOf = (value: unknown): TransactionOrigin | null =>
  value === 'typed' || value === 'imported' || value === 'fed' || value === 'expected' ? value : null;

/** More rows than this in one person's forecast read is not a ledger to guess at. */
const LEDGER_ROW_CAP = 500_000;

const LEDGER_COLUMNS =
  'id, account_id, description, amount, date, type, category, linked_transfer_id, origin, origin_expected_item_id, origin_pattern_subject, origin_occurrence_date';

export type Row = Record<string, unknown>;

/** A stored row as the forecast reads one, or null when it has no amount, day or account. */
export const ledgerRowFrom = (row: Row): ExpectedSourceTransaction | null => {
  const id = text(row.id);
  const accountId = text(row.account_id);
  const amount = num(row.amount);
  const date = text(row.date);
  if (!id || !accountId || amount === null || !date) return null;
  return {
    id,
    accountId,
    description: typeof row.description === 'string' ? row.description : '',
    amount,
    date: date.slice(0, 10),
    type: typeof row.type === 'string' ? row.type : '',
    ...(text(row.category) ? { category: String(row.category) } : {}),
    linkedTransferId: text(row.linked_transfer_id),
    origin: originOf(row.origin),
    originExpectedItemId: text(row.origin_expected_item_id),
    originPatternSubject: text(row.origin_pattern_subject),
    originOccurrenceDate: text(row.origin_occurrence_date)?.slice(0, 10) ?? null,
  };
};

const failed = (what: string, error: { message: string }, status?: number): Error =>
  new Error(`Failed to load ${what}: ${describeSupabaseFailure(error, status)}`);

/** What a forecast reads for these accounts, or null when it could not be read whole. */
export async function loadForecastLedger(
  supabase: SupabaseClient,
  userId: string,
  accountIds: readonly string[]
): Promise<ForecastLedger | null> {
  if (accountIds.length === 0) return null;
  // Each watched account's own rows, and every linked row elsewhere: a
  // transfer pattern is recognised by its other leg (the selector scopes
  // the set to one account itself, so the extra legs cost nothing).
  const rows = await readAllPages<Row>(async (from, to) => {
    const { data, error, status } = await supabase
      .from('transactions')
      .select(LEDGER_COLUMNS)
      .eq('user_id', userId)
      .or(`account_id.in.(${accountIds.join(',')}),linked_transfer_id.not.is.null`)
      .order('id')
      .range(from, to);
    if (error) throw failed('the ledger', error, status);
    return (data ?? []) as Row[];
  }, LEDGER_ROW_CAP);
  if (rows.capped) return null;

  const [verdicts, items, says, pending] = await Promise.all([
    readAllPages<Row>(async (from, to) => {
      const { data, error, status } = await supabase
        .from('suggestion_dismissals')
        .select('id, subject_key')
        .eq('user_id', userId)
        .eq('kind', 'recurring-confirmed')
        .order('id')
        .range(from, to);
      if (error) throw failed('confirmed patterns', error, status);
      return (data ?? []) as Row[];
    }, LEDGER_ROW_CAP),
    // Whole rows, as expectedPlansService reads them: a column a later
    // migration adds must not fail the read before it is applied.
    supabase
      .from('expected_items')
      .select('*')
      .eq('user_id', userId),
    supabase
      .from('expected_item_says')
      .select('*')
      .eq('user_id', userId),
    supabase
      .from('linked_accounts')
      .select('account_id, pending_items, pending_as_of')
      .in('account_id', [...accountIds])
      .not('pending_as_of', 'is', null),
  ]);
  if (verdicts.capped) return null;
  if (items.error) throw failed('expected items', items.error, items.status);
  if (says.error) throw failed('says about expected items', says.error, says.status);
  if (pending.error) throw failed('pending items', pending.error, pending.status);

  const pendingTotals = new Map<string, number>();
  for (const row of (pending.data ?? []) as Row[]) {
    const accountId = text(row.account_id);
    const read = pendingFromColumns(row);
    if (accountId && read && !pendingTotals.has(accountId)) pendingTotals.set(accountId, read.total);
  }
  return {
    transactions: rows.rows.flatMap(row => {
      const read = ledgerRowFrom(row);
      return read ? [read] : [];
    }),
    confirmedKeys: new Set(verdicts.rows.flatMap(row => (text(row.subject_key) ? [String(row.subject_key)] : []))),
    handMade: ((items.data ?? []) as Row[]).flatMap(row => {
      const item = expectedItemFromRow(row);
      return item ? [item] : [];
    }),
    says: ((says.data ?? []) as Row[]).flatMap(row => {
      const say = expectedSayFromRow(row);
      return say ? [say] : [];
    }),
    pendingTotals,
  };
}
