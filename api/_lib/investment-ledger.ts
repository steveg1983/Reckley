import type { SupabaseClient } from '@supabase/supabase-js';
import { toInvestmentEvent, type InvestmentEvent } from '../../src/services/investments/events.js';
import { toHoldings, type InvestmentHolding } from '../../src/services/investments/holding.js';
import type { SymbolPricePoint } from '../../src/services/investments/investmentValuation.js';
import { readAllPages } from './mcp/paging.js';
import { describeSupabaseFailure } from './supabase-failure.js';

/**
 * WHAT A PORTFOLIO IS VALUED FROM, on the server: the three reads the Holdings
 * report makes (services/api/investmentService), for Claude's tools. The rows
 * are read by the same mappers, so a holding here is the one on the screen.
 */
export interface InvestmentLedger {
  holdings: InvestmentHolding[];
  /** Oldest first and, within a day, in the order they were recorded. */
  events: InvestmentEvent[];
  prices: SymbolPricePoint[];
}

type Row = Record<string, unknown>;

/** A price a share a night, for years: past this it is not a portfolio to guess at. */
const ROW_CAP = 500_000;

/** Everything one person's investments are worked out from, or null when it could not be read whole. */
export async function loadInvestmentLedger(supabase: SupabaseClient, userId: string): Promise<InvestmentLedger | null> {
  const failed = (what: string, error: { message: string }, status: number): never => {
    throw new Error(`Failed to load ${what}: ${describeSupabaseFailure(error, status)}`);
  };
  const [holdings, events, prices] = await Promise.all([
    readAllPages<Row>(async (from, to) => {
      const { data, error, status } = await supabase
        .from('investments')
        .select('id, account_id, symbol, name, quantity, cost_basis, current_price, currency, asset_type, purchase_date, purchase_price, last_updated, notes')
        .eq('user_id', userId)
        .order('id', { ascending: true })
        .range(from, to);
      return error ? failed('holdings', error, status) : data;
    }, ROW_CAP),
    readAllPages<Row>(async (from, to) => {
      const { data, error, status } = await supabase
        .from('investment_events')
        .select('id, account_id, symbol, security_name, event_date, kind, quantity, price, fees, amount, currency, source, split_from, fx_rate')
        .eq('user_id', userId)
        .order('event_date', { ascending: true })
        .order('created_at', { ascending: true })
        .order('id', { ascending: true })
        .range(from, to);
      return error ? failed('trades', error, status) : data;
    }, ROW_CAP),
    readAllPages<Row>(async (from, to) => {
      const { data, error, status } = await supabase
        .from('investment_prices')
        .select('symbol, price_date, price, currency')
        .eq('user_id', userId)
        .order('price_date', { ascending: true })
        .order('symbol', { ascending: true })
        .range(from, to);
      return error ? failed('prices', error, status) : data;
    }, ROW_CAP),
  ]);
  if (holdings.capped || events.capped || prices.capped) return null;
  return {
    holdings: toHoldings(holdings.rows),
    events: events.rows.map(toInvestmentEvent).filter((event): event is InvestmentEvent => event !== null),
    prices: prices.rows.map(row => ({
      symbol: String(row.symbol),
      date: String(row.price_date),
      price: String(row.price),
      currency: String(row.currency ?? 'GBP'),
    })),
  };
}
