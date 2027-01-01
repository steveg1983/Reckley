/**
 * A holding's quantity events — the rows of investment_events, typed.
 *
 * An event is the ONLY thing that changes how many units a position holds:
 * a buy, a sell, or a write-off (a worthless delisting — quantity removed at
 * no value; the owner's Money file has exactly one). Dividends and returns
 * of capital are cash and live in the ledger, never here — the owner's
 * ruling, 26 Aug. Events are a view-layer lane: importing them writes no
 * transactions, and a register derives from events + the price series.
 *
 * Figures are register figures in the ACCOUNT's currency; `amount` is a
 * positive magnitude (paid or received) with direction carried by `kind`.
 *
 * TWO MORE KINDS (owner's rulings, 1 Dec 2026; built 4 Dec):
 *
 *  - `reinvest`: a dividend taken as new shares, "a purchase from dividend,
 *    distinct from a purchase from cash". It folds exactly as a buy does
 *    (units in, their cost into the pool). What differs is the money: no cash
 *    leaves anywhere, and the register row that carries the cost is dividend
 *    INCOME of the same amount. The dividend itself is still a ledger row, so
 *    the 26 Aug ruling above stands.
 *  - `split`: a share split or consolidation. `quantity` new units for every
 *    `splitFrom` old ones. The units held multiply by quantity / splitFrom,
 *    what they cost does not move, no money moves, and the last known price
 *    scales the other way so the position is worth what it was.
 *
 * Every fold asks {@link addsUnits} and {@link splitFactor} rather than
 * comparing kinds itself: three folds once read "a buy, else a sale", and a
 * new kind met by that sentence would have been folded as a sale.
 */

import { toDecimal, type DecimalInstance } from '../../utils/decimal.js';

export type InvestmentEventKind = 'buy' | 'reinvest' | 'sell' | 'write_off' | 'split';

const KINDS: readonly InvestmentEventKind[] = ['buy', 'reinvest', 'sell', 'write_off', 'split'];

/** A stored kind, read: null for a word no writer of this app produces. */
export const readEventKind = (value: unknown): InvestmentEventKind | null =>
  KINDS.find((kind) => kind === value) ?? null;

/** Units arrive and their cost joins the pool: a buy, or a dividend taken as shares. */
export const addsUnits = (kind: InvestmentEventKind): kind is 'buy' | 'reinvest' =>
  kind === 'buy' || kind === 'reinvest';

/** Units leave at the pool's average cost: a sale, or a write-off. */
export const removesUnits = (kind: InvestmentEventKind): kind is 'sell' | 'write_off' =>
  kind === 'sell' || kind === 'write_off';

/**
 * What a split multiplies the units held by: new ÷ old. Null for every other
 * kind, and for a split row that does not say its old side (which no writer
 * produces): such a row changes nothing rather than guessing a ratio.
 */
export function splitFactor(event: {
  kind: InvestmentEventKind;
  quantity: string | DecimalInstance;
  splitFrom?: string | DecimalInstance | null;
}): DecimalInstance | null {
  if (event.kind !== 'split') return null;
  if (event.splitFrom === null || event.splitFrom === undefined) return null;
  const from = toDecimal(event.splitFrom);
  const to = toDecimal(event.quantity);
  if (from.isZero() || from.isNegative() || to.isZero() || to.isNegative()) return null;
  return to.dividedBy(from);
}

/**
 * The units held once a split has been applied, to the eight places a unit is
 * stored to. Without the rounding a 1 for 3 of 99 folds to 32.999…, and a part
 * share paid out in cash (sold to eight places) could never leave whole units.
 */
export const unitsAfterSplit = (units: DecimalInstance, factor: DecimalInstance): DecimalInstance =>
  units.times(factor).toDecimalPlaces(8);

export interface InvestmentEvent {
  id: string;
  accountId: string;
  /** null for the securities Money held without a ticker — name identifies. */
  symbol: string | null;
  securityName: string;
  /** YYYY-MM-DD. */
  date: string;
  kind: InvestmentEventKind;
  /** Decimal string, always positive. For a split: the NEW units of the ratio. */
  quantity: string;
  /** Per unit, decimal string; a write-off and a split have none. */
  price: string | null;
  /** Commission and charges, decimal string, when recorded. */
  fees: string | null;
  /** Positive magnitude — paid (buy) or received (sell); '0' for a write-off or a split. */
  amount: string;
  currency: string;
  source: 'import' | 'manual';
  /** A split's OLD units: `quantity` new for every `splitFrom` held. Null otherwise. */
  splitFrom: string | null;
  /**
   * Account money for one unit of the security's own currency, on a trade
   * where they differ. Absent when they do not, and on trades recorded
   * before the rate was kept (foreignTrade.ts says what follows).
   */
  fxRate?: string | null;
}

/** A row headed for the store — an import's unit of work. */
export interface InvestmentEventDraft {
  accountId: string;
  symbol: string | null;
  securityName: string;
  date: string;
  kind: InvestmentEventKind;
  quantity: string;
  price: string | null;
  fees: string | null;
  amount: string;
  currency: string;
  /** A split's old units; absent or null for every other kind. */
  splitFrom?: string | null;
  /** See {@link InvestmentEvent.fxRate}. */
  fxRate?: string | null;
  /** The originating program's per-row id — the store's idempotency key. */
  sourceRef: string;
}

/** The store row, snake-cased — one place owns the mapping. */
export function toInvestmentEvent(row: Record<string, unknown>): InvestmentEvent | null {
  const id = typeof row.id === 'string' ? row.id : null;
  const accountId = typeof row.account_id === 'string' ? row.account_id : null;
  const securityName = typeof row.security_name === 'string' ? row.security_name : null;
  const date = row.event_date == null ? null : String(row.event_date);
  const kind = readEventKind(row.kind);
  if (id === null || accountId === null || securityName === null || date === null || kind === null) {
    return null;
  }
  return {
    id,
    accountId,
    symbol: typeof row.symbol === 'string' && row.symbol !== '' ? row.symbol : null,
    securityName,
    date,
    kind,
    quantity: String(row.quantity ?? '0'),
    price: row.price == null ? null : String(row.price),
    fees: row.fees == null ? null : String(row.fees),
    amount: String(row.amount ?? '0'),
    currency: typeof row.currency === 'string' && row.currency !== '' ? row.currency : 'GBP',
    source: row.source === 'manual' ? 'manual' : 'import',
    splitFrom: row.split_from == null ? null : String(row.split_from),
    fxRate: row.fx_rate == null ? null : String(row.fx_rate)
  };
}
