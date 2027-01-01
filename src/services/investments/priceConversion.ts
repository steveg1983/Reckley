/**
 * A PRICE IN ANOTHER CURRENCY, READ IN THE ACCOUNT'S MONEY.
 *
 * A share priced in dollars inside a sterling account used to count at what
 * was paid for it on every value surface, because two currencies are not
 * arithmetic (26 Dec 2026: found entering a real portfolio, a quarter of it
 * priced abroad). The cost was never the trouble: events are written in the
 * account's money. Only the price needed turning into it.
 *
 * THE RATE IS THE PRICE'S OWN DAY'S, the ECB reference rate for the date the
 * price was recorded, never today's rate over an old price. So a past value
 * stays what it was, and between two prices the value does not move: the
 * same step the valuation makes for every other share.
 *
 * NO RATE, NO GUESS. A currency the rates do not cover, or rates that could
 * not be loaded, answers null, and the position counts at cost and is counted
 * as such, exactly as before.
 */

import { toDecimal, type DecimalInstance } from '../../utils/decimal.js';

/** Units of `to` for one unit of `from`, on a YYYY-MM-DD day. Null when not known. */
export type DayRates = (from: string, to: string, day: string) => DecimalInstance | null;

interface PricedPoint {
  date: string;
  price: string;
  currency: string;
}

/** The price in `currency`, or null when it cannot be known. */
export function priceInMoney(
  point: PricedPoint,
  currency: string,
  rates: DayRates | null
): DecimalInstance | null {
  const price = toDecimal(point.price);
  if (point.currency === currency) return price;
  const rate = rates === null ? null : rates(point.currency, currency, point.date);
  return rate === null ? null : price.times(rate);
}

interface PositionMoney {
  symbol: string | null;
  currency: string;
}

/**
 * Which currencies have to be known, and from which day, to read these
 * positions' prices in their own accounts' money. Null when every price
 * already is, which is most ledgers: those ask for no rates at all.
 */
export function ratesNeeded(
  positions: readonly PositionMoney[],
  prices: ReadonlyArray<PricedPoint & { symbol: string }>
): { currencies: string[]; from: string } | null {
  const moneyBySymbol = new Map<string, Set<string>>();
  for (const position of positions) {
    if (position.symbol === null) continue;
    const money = moneyBySymbol.get(position.symbol) ?? new Set<string>();
    money.add(position.currency);
    moneyBySymbol.set(position.symbol, money);
  }
  const currencies = new Set<string>();
  let from: string | null = null;
  for (const point of prices) {
    for (const money of moneyBySymbol.get(point.symbol) ?? []) {
      if (money === point.currency) continue;
      currencies.add(money);
      currencies.add(point.currency);
      if (from === null || point.date < from) from = point.date;
    }
  }
  return from === null ? null : { currencies: [...currencies].sort(), from };
}
