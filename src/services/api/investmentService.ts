/**
 * Holdings — the cloud half.
 *
 * public.investments has existed since the initial schema and NOTHING wrote to
 * it. Holdings were kept on `Account.holdings`, which api/accountMapping.ts
 * strips on every write (it is not a column of `accounts`), so every holding
 * anyone ever entered was discarded the moment the modal closed. This service
 * is where a holding actually goes.
 *
 * ── IT IS NOW THE PORT'S CLOUD HALF, NOT THE PAGE'S SERVICE ─────────────────
 *
 * `pages/Investments.tsx` used to call these four methods directly, with a
 * `userIdService` lookup at every call site — the last region of the data layer
 * that had never gone through `dataPort`. `src/desktop/routes.ts` recorded the
 * consequence as a measurement rather than an opinion: *"holdings are the one
 * part of the ledger that never went through the seam, so this page talks to
 * Supabase DIRECTLY"*, which is what kept the Investments route out of a device
 * window.
 *
 * The queries below are UNCHANGED — the same columns, the same `.eq()` pairs,
 * the same refusals, byte for byte. What changed is who calls them:
 * `DataServiceImpl` does, on its cloud branch, exactly as it delegates budgets
 * and goals to `PlanningService`. The page asks the seam.
 *
 * ── WHAT A HOLDING IS AND IS NOT ────────────────────────────────────────────
 * A row here is a POSITION: a symbol, how many units, what they cost. It is NOT
 * the value of the account. The Investments page's headline figures come from
 * utils/portfolioSummary, which totals the LEDGER (opening balance plus
 * transactions across the investment↔cash pair) — that is the page's source of
 * truth and this table must never be added to it. Holdings × price is a
 * separate, clearly-labelled MARKET view that sits alongside the ledger figure.
 * Adding the two would count the same money twice.
 *
 * ── THE SHAPES LIVE NEXT DOOR, AND THIS FILE RE-EXPORTS THEM ────────────────
 *
 * `services/investments/holding.ts` holds the types, the asset-type list and
 * `toHolding`, because this module's first line is `import { supabase }` and a
 * desktop bundle may not contain one. Every name is re-exported here so that no
 * importer moved — the same arrangement `backupService.ts` has with
 * `backup/format.ts` since slice 27, and for the same reason.
 *
 * ── SECURITY ────────────────────────────────────────────────────────────────
 * RLS does the enforcing: investments_all_own (FOR ALL TO authenticated, USING
 * and WITH CHECK on user_id = public.requesting_user_id()) was created by
 * 20260610130000_restore_rls_data_isolation.sql and RLS is enabled on the
 * table. The explicit `.eq('user_id', userId)` on every read and write is
 * defence in depth in the same style as the rest of the data layer — a
 * mis-routed id fails to match a row instead of relying on the policy alone.
 *
 * Every method THROWS on failure. A holding that silently fails to save is the
 * exact bug this service exists to end.
 */

import { readEveryPage } from './everyPage';
import { supabase, handleSupabaseError } from './supabaseClient';
import { createScopedLogger } from '../../loggers/scopedLogger';
import {
  readEventKind,
  toInvestmentEvent,
  type InvestmentEvent,
  type InvestmentEventDraft,
  type InvestmentEventKind
} from '../investments/events';
import { toHolding, toHoldings, type InvestmentHolding } from '../investments/holding';

export {
  INVESTMENT_ASSET_TYPES,
  toHolding,
  toHoldings
} from '../investments/holding';
export type {
  InvestmentAssetType,
  InvestmentChanges,
  InvestmentDraft,
  InvestmentHolding,
  QuoteWriteback
} from '../investments/holding';

import type {
  InvestmentChanges,
  InvestmentDraft,
  QuoteWriteback
} from '../investments/holding';

/**
 * ONE STRING LITERAL, not a concatenation: supabase-js parses this at the type
 * level to shape the row it returns, and a computed string collapses every
 * result to GenericStringError. Keep it on one line however long it gets.
 */
const SELECTED_COLUMNS = 'id, account_id, symbol, name, quantity, cost_basis, current_price, currency, asset_type, purchase_date, purchase_price, last_updated, notes';

/** An event's columns, with and without the split's: literals, for the reason above. */
const EVENT_COLUMNS = 'id, account_id, symbol, security_name, event_date, kind, quantity, price, fees, amount, currency, source';
const EVENT_COLUMNS_WITH_SPLIT = 'id, account_id, symbol, security_name, event_date, kind, quantity, price, fees, amount, currency, source, split_from';
const EVENT_COLUMNS_WITH_RATE = 'id, account_id, symbol, security_name, event_date, kind, quantity, price, fees, amount, currency, source, split_from, fx_rate';

const requireClient = (action: string) => {
  if (!supabase) {
    throw new Error(`Not connected — ${action} could not be saved.`);
  }
  return supabase;
};

/** A row that came back unreadable is a save we cannot confirm. Say so. */
const readBack = (data: Record<string, unknown> | null): InvestmentHolding => {
  const holding = data ? toHolding(data) : null;
  if (!holding) {
    throw new Error('This holding was saved but could not be read back — reload and check.');
  }
  return holding;
};

export class InvestmentService {
  private static logger = createScopedLogger('InvestmentService');

  /** Every holding this user owns, newest symbol order-independent. */
  static async list(userId: string): Promise<InvestmentHolding[]> {
    if (!supabase) return [];

    const { data, error } = await supabase
      .from('investments')
      .select(SELECTED_COLUMNS)
      .eq('user_id', userId)
      .order('symbol', { ascending: true });

    if (error) {
      this.logger.error('Failed to load holdings', error);
      throw new Error(handleSupabaseError(error));
    }

    return toHoldings(data ?? []);
  }

  static async create(userId: string, draft: InvestmentDraft): Promise<InvestmentHolding> {
    const client = requireClient('this holding');

    // cost_basis is DERIVED from quantity × averageCost rather than stored
    // beside it: two numbers that must agree are two numbers that will not.
    const costBasis = draft.quantity.times(draft.averageCost);

    const { data, error } = await client
      .from('investments')
      .insert({
        user_id: userId,
        account_id: draft.accountId,
        symbol: draft.symbol.trim().toUpperCase(),
        name: draft.name.trim() || draft.symbol.trim().toUpperCase(),
        // Numerics go over the wire as STRINGS: a JSON number would round-trip
        // 8-decimal quantities and sub-penny prices through a float first.
        quantity: draft.quantity.toString(),
        cost_basis: costBasis.toString(),
        purchase_price: draft.averageCost.toString(),
        // Born priced: the buy is a price observation, and "Not priced" on a
        // share bought at a known figure reads as a fault (the owner, 27
        // Aug). A later quote refresh overwrites, as it always did.
        current_price: draft.currentPrice !== undefined ? draft.currentPrice.toString() : null,
        last_updated: draft.currentPrice !== undefined && draft.purchaseDate
          ? draft.purchaseDate.toISOString()
          : null,
        purchase_date: draft.purchaseDate ? draft.purchaseDate.toISOString().slice(0, 10) : null,
        currency: draft.currency,
        asset_type: draft.assetType ?? 'stock',
        notes: draft.notes ?? null
      })
      .select(SELECTED_COLUMNS)
      .single();

    if (error) {
      this.logger.error('Failed to add holding', error);
      throw new Error(handleSupabaseError(error));
    }
    return readBack(data);
  }

  static async update(
    userId: string,
    id: string,
    changes: InvestmentChanges
  ): Promise<InvestmentHolding> {
    const client = requireClient('this change');

    const columns: Record<string, unknown> = { updated_at: new Date().toISOString() };
    if (changes.symbol !== undefined) columns.symbol = changes.symbol.trim().toUpperCase();
    if (changes.name !== undefined) columns.name = changes.name.trim();
    if (changes.currency !== undefined) columns.currency = changes.currency;
    if (changes.assetType !== undefined) columns.asset_type = changes.assetType;
    if (changes.notes !== undefined) columns.notes = changes.notes;

    // Quantity and unit cost move cost_basis together or not at all — writing
    // one without recomputing the other would leave the row describing a
    // position that was never held.
    if (changes.quantity !== undefined || changes.averageCost !== undefined) {
      const current = await this.findOne(userId, id);
      if (!current) {
        throw new Error('That holding no longer exists — reload the page.');
      }
      const quantity = changes.quantity ?? current.quantity;
      const averageCost = changes.averageCost ?? current.averageCost;
      columns.quantity = quantity.toString();
      columns.cost_basis = quantity.times(averageCost).toString();
      columns.purchase_price = averageCost.toString();
    }

    const { data, error } = await client
      .from('investments')
      .update(columns)
      .eq('id', id)
      .eq('user_id', userId)
      .select(SELECTED_COLUMNS)
      .single();

    if (error) {
      this.logger.error('Failed to update holding', error);
      throw new Error(handleSupabaseError(error));
    }
    return readBack(data);
  }

  static async remove(userId: string, id: string): Promise<void> {
    const client = requireClient('this deletion');

    const { error } = await client
      .from('investments')
      .delete()
      .eq('id', id)
      .eq('user_id', userId);

    if (error) {
      this.logger.error('Failed to delete holding', error);
      throw new Error(handleSupabaseError(error));
    }
  }

  /**
   * Write fetched prices back onto this user's rows.
   *
   * Only current_price and last_updated move: quantity, cost basis and account
   * are the user's data and a price refresh has no business touching them.
   * `market_value` is deliberately NOT written — it is quantity × price, and a
   * stored copy of a derived number is a copy that goes stale. The screen
   * computes it, so a holding can never display a value its own price
   * contradicts.
   *
   * Returns how many rows were repriced, so the caller can say "3 of 5 updated"
   * rather than claiming success it did not verify.
   */
  static async applyQuotes(userId: string, quotes: readonly QuoteWriteback[]): Promise<number> {
    if (quotes.length === 0) return 0;
    const client = requireClient('these prices');

    let updated = 0;
    const priceHistory: Array<{
      user_id: string;
      symbol: string;
      price_date: string;
      price: string;
      currency: string;
      source: 'quote';
    }> = [];
    for (const quote of quotes) {
      const { data, error } = await client
        .from('investments')
        .update({
          current_price: quote.price,
          last_updated: quote.asOf,
          updated_at: new Date().toISOString()
        })
        .eq('user_id', userId)
        .eq('symbol', quote.symbol)
        // currency too: the history row below records the price in the
        // SECURITY's currency, and the holding row is the authority on what
        // that is — the quote reply is not asked, so the two cannot disagree.
        .select('id, currency');

      if (error) {
        this.logger.error('Failed to store price', error);
        throw new Error(handleSupabaseError(error));
      }
      updated += data?.length ?? 0;

      // ── The price becomes HISTORY, not just the current snapshot ──────────
      // current_price above is overwritten on every refresh, which is why the
      // app could never answer "what was this worth on the 3rd of June?".
      // Each refresh now also files the day's price in investment_prices —
      // the table the owner's own Microsoft Money file models (SP: 249 price
      // rows against 140 security transactions; value is shares × price-as-at
      // -date, measured 27 Aug 2026). One row per (user, symbol, day); a
      // second refresh the same day REPLACES, because the day's price is one
      // fact. Only symbols that matched a holding are recorded — a stray
      // quote for something the user no longer holds is not their history.
      const currency = data?.[0]?.currency;
      if ((data?.length ?? 0) > 0) {
        priceHistory.push({
          user_id: userId,
          symbol: quote.symbol,
          // The UTC date of the quote. asOf is full ISO 8601; the date part
          // is what a price series keys on, exactly as Money's SP.dt did.
          price_date: quote.asOf.slice(0, 10),
          price: quote.price,
          currency: typeof currency === 'string' && currency.trim() !== '' ? currency : 'GBP',
          source: 'quote'
        });
      }
    }

    if (priceHistory.length > 0) {
      const { error } = await client
        .from('investment_prices')
        .upsert(priceHistory, { onConflict: 'user_id,symbol,price_date' });
      if (error) {
        // Loud, not silent: the snapshots above already landed, so a retry is
        // safe and idempotent — but a history that quietly failed to record
        // would surface months later as a gap nobody can explain.
        this.logger.error('Failed to record price history', error);
        throw new Error(handleSupabaseError(error));
      }
    }
    return updated;
  }

  /**
   * File another program's price history — Money's SP table, typically.
   *
   * ON CONFLICT DO NOTHING, not update: 'import' is the WEAKEST provenance.
   * A day already priced by a quote fetch, a typed figure or a trade keeps
   * what it has; the import fills gaps and only gaps. That also makes a
   * re-run of the same file a clean no-op rather than a rewrite.
   *
   * Returns how many rows were actually written, so the door can say
   * "131 imported, 4 already present" instead of claiming the batch.
   */
  static async importPriceHistory(
    userId: string,
    rows: readonly { symbol: string; date: string; price: string; currency: string }[],
    /**
     * 'trade' when the rows are prices IMPLIED by live buys and sells
     * (slice 4): same never-overwrite behaviour — a day already priced by a
     * quote or a typed figure keeps what it has, and the trade's own record
     * lives in investment_events regardless.
     */
    source: 'import' | 'trade' = 'import'
  ): Promise<number> {
    if (rows.length === 0) return 0;
    const client = requireClient('this price history');

    let inserted = 0;
    for (let start = 0; start < rows.length; start += 500) {
      const chunk = rows.slice(start, start + 500).map((row) => ({
        user_id: userId,
        symbol: row.symbol,
        price_date: row.date,
        price: row.price,
        currency: row.currency,
        source
      }));
      const { data, error } = await client
        .from('investment_prices')
        .upsert(chunk, { onConflict: 'user_id,symbol,price_date', ignoreDuplicates: true })
        .select('id');
      if (error) {
        this.logger.error('Failed to import price history', error);
        throw new Error(handleSupabaseError(error));
      }
      inserted += data?.length ?? 0;
    }
    return inserted;
  }

  /**
   * A symbol's full price series, oldest first — the register derives from it.
   */
  static async listPrices(
    userId: string,
    symbol: string
  ): Promise<Array<{ date: string; price: string; source: 'quote' | 'manual' | 'trade' | 'import'; currency: string }>> {
    const client = requireClient('this price history');
    const { rows, error } = await readEveryPage((from, to) => client
      .from('investment_prices')
      .select('price_date, price, source, currency')
      .eq('user_id', userId)
      .eq('symbol', symbol)
      .order('price_date', { ascending: true })
      .range(from, to));
    if (error) {
      this.logger.error('Failed to read price history', error);
      throw new Error(handleSupabaseError(error));
    }
    return rows.map((row) => ({
      date: String(row.price_date),
      price: String(row.price),
      source: row.source as 'quote' | 'manual' | 'trade' | 'import',
      // The SECURITY's currency — the event registers refuse to mix a
      // foreign series into account money, and need this to know.
      currency: String(row.currency ?? 'GBP')
    }));
  }

  /**
   * Erase one position's events — the DELETE-a-holding path (slice 4): a
   * deleted holding is "this record was a mistake", and its events are the
   * same mistake. A SALE is the real ending and never comes here.
   */
  static async deleteEventsFor(userId: string, accountId: string, symbol: string): Promise<void> {
    const client = requireClient('this trading history');
    const { error } = await client
      .from('investment_events')
      .delete()
      .eq('user_id', userId)
      .eq('account_id', accountId)
      .eq('symbol', symbol);
    if (error) {
      this.logger.error('Failed to erase trading history', error);
      throw new Error(handleSupabaseError(error));
    }
  }

  /**
   * The owner types a price — the register's Revalue action, and the local
   * edition's only pricing path by design (when its lane lands).
   *
   * MANUAL IS THE STRONGEST PROVENANCE, so unlike an import this OVERWRITES
   * the day: a person deliberately restating today's figure means the stored
   * one was wrong. The holding's current_price snapshot moves too, but only
   * when this price is the newest the symbol has — restating a HISTORICAL
   * day must not stamp an old price over today's.
   */
  static async recordManualPrice(
    userId: string,
    entry: { symbol: string; date: string; price: string; currency: string }
  ): Promise<void> {
    const client = requireClient('this price');
    const { error } = await client
      .from('investment_prices')
      .upsert(
        [{
          user_id: userId,
          symbol: entry.symbol,
          price_date: entry.date,
          price: entry.price,
          currency: entry.currency,
          source: 'manual' as const,
          updated_at: new Date().toISOString()
        }],
        { onConflict: 'user_id,symbol,price_date' }
      );
    if (error) {
      this.logger.error('Failed to record manual price', error);
      throw new Error(handleSupabaseError(error));
    }

    // Is this the newest date the symbol has? Only then does the snapshot move.
    const { data: newer, error: newerError } = await client
      .from('investment_prices')
      .select('price_date')
      .eq('user_id', userId)
      .eq('symbol', entry.symbol)
      .gt('price_date', entry.date)
      .limit(1);
    if (newerError) {
      this.logger.error('Failed to check price recency', newerError);
      throw new Error(handleSupabaseError(newerError));
    }
    if ((newer?.length ?? 0) === 0) {
      const { error: snapError } = await client
        .from('investments')
        .update({
          current_price: entry.price,
          last_updated: `${entry.date}T00:00:00.000Z`,
          updated_at: new Date().toISOString()
        })
        .eq('user_id', userId)
        .eq('symbol', entry.symbol);
      if (snapError) {
        this.logger.error('Failed to move the price snapshot', snapError);
        throw new Error(handleSupabaseError(snapError));
      }
    }
  }

  /**
   * File another program's quantity events — Money's buys/sells/write-offs.
   *
   * IGNORE DUPLICATES on (user, source_ref): every imported row carries the
   * originating program's own per-row GUID, so a re-run of the same file is
   * a no-op by construction — the price import's contract, and events write
   * NO transactions (the cash side of every historical trade already lives
   * in the ledger from the full migration; events are the view-layer lane
   * the registers derive from).
   *
   * Returns how many rows were actually written, so the door can say
   * "92 imported, 0 already present" instead of claiming the batch.
   */
  static async importEvents(
    userId: string,
    rows: readonly InvestmentEventDraft[]
  ): Promise<number> {
    if (rows.length === 0) return 0;
    const client = requireClient('this trading history');

    let inserted = 0;
    for (let start = 0; start < rows.length; start += 500) {
      const chunk = rows.slice(start, start + 500).map((row) => ({
        user_id: userId,
        account_id: row.accountId,
        symbol: row.symbol,
        security_name: row.securityName,
        event_date: row.date,
        kind: row.kind,
        quantity: row.quantity,
        price: row.price,
        fees: row.fees,
        amount: row.amount,
        currency: row.currency,
        source: 'import' as const,
        source_ref: row.sourceRef
      }));
      const { data, error } = await client
        .from('investment_events')
        .upsert(chunk, { onConflict: 'user_id,source_ref', ignoreDuplicates: true })
        .select('id');
      if (error) {
        this.logger.error('Failed to import trading history', error);
        throw new Error(handleSupabaseError(error));
      }
      inserted += data?.length ?? 0;
    }
    return inserted;
  }

  /**
   * One account's quantity events, oldest first — a portfolio's trading
   * history, and what the closed-portfolio registers derive from.
   */
  static async listEvents(userId: string, accountId: string): Promise<InvestmentEvent[]> {
    return this.readEvents(userId, accountId);
  }

  /**
   * The one read behind both lists. The newest columns are asked for first,
   * `fx_rate` (migration 20261226120000) and then `split_from`
   * (20261204150000); a database that does not have one yet answers 42703,
   * and the read is asked again without it, so the registers and net worth
   * keep working in the hours between a deploy and the migration.
   */
  private static async readEvents(userId: string, accountId: string | null): Promise<InvestmentEvent[]> {
    const client = requireClient('this trading history');
    const read = async (columns: 'rate' | 'split' | 'plain'): Promise<{
      rows: Record<string, unknown>[];
      error: { code?: string; message: string } | null;
    }> => {
      return readEveryPage<Record<string, unknown>, { code?: string; message: string }>((from, to) => {
        const table = client.from('investment_events');
        const selected =
          columns === 'rate' ? table.select(EVENT_COLUMNS_WITH_RATE)
            : columns === 'split' ? table.select(EVENT_COLUMNS_WITH_SPLIT)
              : table.select(EVENT_COLUMNS);
        const owned = selected.eq('user_id', userId);
        const scoped = accountId === null ? owned : owned.eq('account_id', accountId);
        // Within a day, the order they were recorded in: a part share is sold
        // AFTER the split that left it over.
        return scoped
          .order('event_date', { ascending: true })
          .order('created_at', { ascending: true })
          .order('id', { ascending: true })
          .range(from, to);
      });
    };
    let answer = await read('rate');
    if (answer.error?.code === '42703') answer = await read('split');
    if (answer.error?.code === '42703') answer = await read('plain');
    if (answer.error !== null) {
      this.logger.error('Failed to read trading history', answer.error);
      throw new Error(handleSupabaseError(answer.error));
    }
    const events: InvestmentEvent[] = [];
    for (const row of answer.rows) {
      const event = toInvestmentEvent(row);
      if (event !== null) events.push(event);
    }
    return events;
  }

  /**
   * ONE quantity event, typed by hand — a live buy or sell (slice 4).
   *
   * source='manual', no source ref: idempotency is the IMPORT lane's
   * contract (a file can be re-run); a person's second identical buy is a
   * second buy. Throws on failure — an event that silently failed to record
   * would surface as a register missing a trade nobody can explain.
   */
  static async recordEvent(
    userId: string,
    draft: Omit<InvestmentEventDraft, 'sourceRef'>
  ): Promise<void> {
    const client = requireClient('this trade');
    const row = {
      user_id: userId,
      account_id: draft.accountId,
      symbol: draft.symbol,
      security_name: draft.securityName,
      event_date: draft.date,
      kind: draft.kind,
      quantity: draft.quantity,
      price: draft.price,
      fees: draft.fees,
      amount: draft.amount,
      currency: draft.currency,
      source: 'manual' as const,
      source_ref: null,
      // Named only for a split: a database without the column refuses the
      // whole insert when it is named, and every other kind has none.
      ...(draft.splitFrom == null ? {} : { split_from: draft.splitFrom })
    };
    const table = client.from('investment_events');
    const first = await table.insert([draft.fxRate == null ? row : { ...row, fx_rate: draft.fxRate }]);
    let error = first.error;
    // PGRST204 is the API's word for a column it does not know. The money rows
    // are already written, so the trade is saved without its rate rather than
    // lost: every figure in the account's money is right either way.
    if (error !== null && draft.fxRate != null && (error.code === 'PGRST204' || error.code === '42703')) {
      error = (await client.from('investment_events').insert([row])).error;
    }
    if (error) {
      this.logger.error('Failed to record trade', error);
      throw new Error(handleSupabaseError(error));
    }
  }

  /**
   * Move ONE trade to a different day. Two records move as one decision:
   * the event's own date, and the trade-implied price row — a price whose
   * source is 'trade' was asserted BY this trade, so it belongs on the day
   * the trade now claims and is false on the day it no longer does. A price
   * someone typed or a quote fetched (stronger provenance) is never touched:
   * the re-record at the new date uses ignoreDuplicates exactly like the
   * original write, so a day already priced keeps what it has.
   */
  static async moveEventDate(
    userId: string,
    eventId: string,
    newDate: string
  ): Promise<{ previousDate: string }> {
    const client = requireClient('this trade');
    const { data: row, error: readError } = await client
      .from('investment_events')
      .select('event_date, symbol, currency')
      .eq('id', eventId)
      .eq('user_id', userId)
      .maybeSingle();
    if (readError || !row) {
      if (readError) {
        this.logger.error('Failed to read the trade to move', readError);
        throw new Error(handleSupabaseError(readError));
      }
      throw new Error('That trade no longer exists.');
    }
    const previousDate = String(row.event_date);

    const { error: updateError } = await client
      .from('investment_events')
      .update({ event_date: newDate })
      .eq('id', eventId)
      .eq('user_id', userId);
    if (updateError) {
      this.logger.error('Failed to move the trade', updateError);
      throw new Error(handleSupabaseError(updateError));
    }

    // The trade-implied price rides along; read-before-delete so its figure
    // survives the move. The client types rows loosely, so the symbol is
    // pinned to a string once and used everywhere.
    const symbol = row.symbol === null || row.symbol === undefined ? null : String(row.symbol);
    if (symbol !== null && previousDate !== newDate) {
      const { data: priceRow } = await client
        .from('investment_prices')
        .select('price, currency')
        .eq('user_id', userId)
        .eq('symbol', symbol)
        .eq('price_date', previousDate)
        .eq('source', 'trade')
        .maybeSingle();
      if (priceRow) {
        await client
          .from('investment_prices')
          .delete()
          .eq('user_id', userId)
          .eq('symbol', symbol)
          .eq('price_date', previousDate)
          .eq('source', 'trade');
        await client
          .from('investment_prices')
          .upsert(
            [{
              user_id: userId,
              symbol,
              price_date: newDate,
              price: String(priceRow.price),
              currency: String(priceRow.currency ?? row.currency ?? 'GBP'),
              source: 'trade'
            }],
            { onConflict: 'user_id,symbol,price_date', ignoreDuplicates: true }
          );
      }
    }
    return { previousDate };
  }

  /**
   * Delete ONE trade. The trade-implied price goes with it UNLESS another
   * event of the same security still asserts that day — two buys on one day
   * share a price row, and the survivor keeps its anchor. Read-before-
   * delete, so the caller learns what the event said and can settle the
   * register rows that carried its money.
   */
  static async deleteEvent(
    userId: string,
    eventId: string
  ): Promise<{ date: string; kind: InvestmentEventKind; quantity: string; amount: string; symbol: string | null }> {
    const client = requireClient('this trade');
    const { data: row, error: readError } = await client
      .from('investment_events')
      .select('account_id, event_date, kind, quantity, amount, symbol')
      .eq('id', eventId)
      .eq('user_id', userId)
      .maybeSingle();
    if (readError || !row) {
      if (readError) {
        this.logger.error('Failed to read the trade to delete', readError);
        throw new Error(handleSupabaseError(readError));
      }
      throw new Error('That trade no longer exists.');
    }
    const date = String(row.event_date);
    const symbol = row.symbol === null || row.symbol === undefined ? null : String(row.symbol);

    const { error: deleteError } = await client
      .from('investment_events')
      .delete()
      .eq('id', eventId)
      .eq('user_id', userId);
    if (deleteError) {
      this.logger.error('Failed to delete the trade', deleteError);
      throw new Error(handleSupabaseError(deleteError));
    }

    if (symbol !== null) {
      const { data: siblings } = await client
        .from('investment_events')
        .select('id')
        .eq('user_id', userId)
        .eq('symbol', symbol)
        .eq('event_date', date)
        .limit(1);
      if (!siblings || siblings.length === 0) {
        await client
          .from('investment_prices')
          .delete()
          .eq('user_id', userId)
          .eq('symbol', symbol)
          .eq('price_date', date)
          .eq('source', 'trade');
      }
    }

    const kind = readEventKind(row.kind);
    if (kind === null) {
      throw new Error('That trade was deleted, but what kind it was could not be read. Reload and check the holding.');
    }
    return {
      date,
      kind,
      quantity: String(row.quantity),
      amount: String(row.amount),
      symbol
    };
  }

  /**
   * EVERY quantity event the user has, oldest first — what the net-worth
   * valuation folds. One query, not one per account: the walks value all
   * accounts at once, and the owner has over a hundred closed ones.
   */
  static async listAllEvents(userId: string): Promise<InvestmentEvent[]> {
    return this.readEvents(userId, null);
  }

  /**
   * EVERY dated price the user has, with its symbol and currency — the other
   * half of the valuation fold. The per-symbol read stays for the registers.
   *
   * Read page by page: a row a share a night passes the 1,000 rows one request
   * may answer with inside two months, and in date order the ones left off
   * would be the NEWEST, so net worth would stop moving and nothing would say so.
   */
  static async listAllPrices(
    userId: string
  ): Promise<Array<{ symbol: string; date: string; price: string; currency: string }>> {
    const client = requireClient('this price history');
    const { rows, error } = await readEveryPage((from, to) => client
      .from('investment_prices')
      .select('symbol, price_date, price, currency')
      .eq('user_id', userId)
      .order('price_date', { ascending: true })
      .order('symbol', { ascending: true })
      .range(from, to));
    if (error) {
      this.logger.error('Failed to read price history', error);
      throw new Error(handleSupabaseError(error));
    }
    return rows.map((row) => ({
      symbol: String(row.symbol),
      date: String(row.price_date),
      price: String(row.price),
      currency: String(row.currency ?? 'GBP')
    }));
  }

  private static async findOne(userId: string, id: string): Promise<InvestmentHolding | null> {
    if (!supabase) return null;

    const { data, error } = await supabase
      .from('investments')
      .select(SELECTED_COLUMNS)
      .eq('id', id)
      .eq('user_id', userId)
      .maybeSingle();

    if (error || !data) return null;
    return toHolding(data);
  }
}
