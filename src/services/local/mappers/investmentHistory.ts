/**
 * The trades and past prices behind a holding, between the app's shapes and the
 * ledger file's.
 *
 * ── WHY A FIGURE IS ROUNDED ON THE WAY IN ───────────────────────────────────
 *
 * The app works these out (a price per unit is money ÷ units, a rate is one
 * total ÷ another) and sends every place it got. Postgres rounds to the
 * column's scale; the crate REFUSES a place it cannot keep, so that nothing is
 * ever dropped without somebody deciding to (M-2). This is where it is decided:
 * half away from zero, which is Postgres's own rule for `numeric`, at the
 * cloud's own scales. So the two engines keep the same figure.
 */

import Decimal from 'decimal.js';
import { toDecimal } from '../../../utils/decimal';
import type { InvestmentEventDraft } from '../../investments/events';
import { text } from './values';

const UNIT_PLACES = 8;
const MONEY_PLACES = 2;
const RATE_PLACES = 10;

const kept = (figure: string, places: number): string =>
  toDecimal(figure).toDecimalPlaces(places, Decimal.ROUND_HALF_UP).toFixed();

const keptOrNone = (figure: string | null | undefined, places: number): string | null =>
  figure === null || figure === undefined ? null : kept(figure, places);

/** One trade as `record_investment_event` and the import read it. */
export const toEventRow = (draft: Omit<InvestmentEventDraft, 'sourceRef'>): Record<string, unknown> => ({
  account_id: draft.accountId,
  symbol: draft.symbol,
  security_name: draft.securityName,
  event_date: draft.date,
  kind: draft.kind,
  quantity: kept(draft.quantity, UNIT_PLACES),
  price: keptOrNone(draft.price, UNIT_PLACES),
  fees: keptOrNone(draft.fees, MONEY_PLACES),
  amount: kept(draft.amount, MONEY_PLACES),
  currency: draft.currency,
  split_from: keptOrNone(draft.splitFrom, UNIT_PLACES),
  fx_rate: keptOrNone(draft.fxRate, RATE_PLACES)
});

/** One day's price as the file reads it. */
export const toPriceRow = (
  entry: { symbol: string; date: string; price: string; currency: string }
): Record<string, unknown> => ({
  symbol: entry.symbol,
  price_date: entry.date,
  price: kept(entry.price, UNIT_PLACES),
  currency: entry.currency
});

const EVENT_FIGURES = ['quantity', 'price', 'fees', 'amount', 'split_from', 'fx_rate'] as const;

/**
 * A trade's row with its figures written as the cloud's come back: `10`, not
 * `10.00000000`. The value is the same; a screen that prints one is not left
 * printing the file's padding.
 */
export const plainFigures = (row: Record<string, unknown>): Record<string, unknown> => {
  const plain = { ...row };
  for (const key of EVENT_FIGURES) {
    const figure = row[key];
    if (typeof figure === 'string') plain[key] = toDecimal(figure).toFixed();
  }
  return plain;
};

export interface InvestmentPrice {
  symbol: string;
  date: string;
  price: string;
  currency: string;
  source: 'quote' | 'manual' | 'trade' | 'import';
}

const isPriceSource = (value: unknown): value is InvestmentPrice['source'] =>
  value === 'quote' || value === 'manual' || value === 'trade' || value === 'import';

/** A row the file wrote and cannot describe is a fault, never a price of nothing. */
export const toInvestmentPrice = (row: Record<string, unknown>): InvestmentPrice => {
  const symbol = text(row.symbol);
  const date = text(row.price_date);
  const price = text(row.price);
  const currency = text(row.currency);
  if (
    symbol === undefined || date === undefined || price === undefined ||
    currency === undefined || !isPriceSource(row.source)
  ) {
    throw new Error('The ledger file answered with a past price it could not describe.');
  }
  return { symbol, date, price: toDecimal(price).toFixed(), currency, source: row.source };
};
