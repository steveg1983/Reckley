import Decimal from 'decimal.js';
import { MINOR_UNIT_CURRENCIES } from './minorUnits.js';

/**
 * IS THIS FUND PRICE IN POUNDS OR IN PENCE?
 *
 * Twelve Data labels a London-listed fund `GBp` and quotes it in POUNDS (found
 * on 26 December 2026, when funds came back at a hundredth of the price the
 * fund manager gave). Its label is therefore no evidence for a fund, and
 * neither is the size of the number: 250 is a fair price in either unit.
 *
 * What does settle it is the last price held. The two readings are a hundred
 * times apart and a fund does not move threefold between two prices, so at
 * most one of them can fit. When neither fits, or the prices held disagree
 * about which does, there is NO price: a price missing is better than one a
 * hundred times out.
 */

/** A fund named by its Morningstar code on the London suffix, `0P0000AAAA.L`. */
const FUND_SYMBOL = /^0P[0-9A-Z]{8}\.L$/;

export const isFundSymbol = (symbol: string): boolean => FUND_SYMBOL.test(symbol);

/** Prices already held for a symbol, in the major unit, as decimal strings. */
export type LastKnownPrices = ReadonlyMap<string, readonly string[]>;

/** How far a price may stand from the last one held, either way. */
const FURTHEST_MOVE = 3;

const isPositive = (value: Decimal): boolean => value.isFinite() && value.greaterThan(0);

/**
 * What to divide a fund's quoted price by to get the major unit: 1, or 100
 * when it was quoted in pence. Null when the prices held cannot settle it.
 */
export function fundPriceDivisor(
  price: string,
  currency: string,
  held: readonly string[]
): number | null {
  const quoted = new Decimal(price);
  const references = held.map((value) => new Decimal(value)).filter(isPositive);
  if (!isPositive(quoted) || references.length === 0) return null;

  const major = MINOR_UNIT_CURRENCIES[currency]?.major ?? currency.toUpperCase();
  const minor = Object.values(MINOR_UNIT_CURRENCIES).find((unit) => unit.major === major);
  const readings = minor === undefined ? [1] : [1, minor.perMajor];

  const fits = readings.filter((divisor) => references.every((reference) => {
    const move = quoted.dividedBy(divisor).dividedBy(reference);
    return move.lessThanOrEqualTo(FURTHEST_MOVE) && move.times(FURTHEST_MOVE).greaterThanOrEqualTo(1);
  }));
  return fits.length === 1 ? fits[0] : null;
}

/** The fund prices in a set of holding rows, by symbol. Other holdings need no check. */
export function lastKnownFundPrices(
  rows: ReadonlyArray<{ symbol?: unknown; current_price?: unknown }>
): LastKnownPrices {
  const prices = new Map<string, string[]>();
  for (const { symbol, current_price: price } of rows) {
    if (typeof symbol !== 'string' || (typeof price !== 'string' && typeof price !== 'number')) continue;
    const key = symbol.trim().toUpperCase();
    if (!isFundSymbol(key)) continue;
    prices.set(key, [...(prices.get(key) ?? []), String(price)]);
  }
  return prices;
}
