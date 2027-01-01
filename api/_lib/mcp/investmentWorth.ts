/**
 * What an account is worth beyond its register, for every tool that quotes a
 * balance: an investment register carries its holdings at cost, and the app's
 * screens add what the prices have done since (`buildInvestmentValuation`). So
 * do these, or Claude's net worth is not the Dashboard's (1 Jan 2027).
 */

import { buildInvestmentValuation, type InvestmentValuation, type SymbolPricePoint } from '../../../src/services/investments/investmentValuation.js';
import { ratesNeeded, type DayRates } from '../../../src/services/investments/priceConversion.js';
import { dayRatesFor, type LoadRates } from '../flow-rates.js';
import type { InvestmentLedger } from '../investment-ledger.js';

/**
 * The prices that value the days from `from` to `to`: those in between, and
 * before them each share's newest in each currency. The rest value nothing
 * here, and would have exchange rates fetched for years.
 */
export function pricesBetween(prices: readonly SymbolPricePoint[], from: string, to: string): SymbolPricePoint[] {
  const newest = new Map<string, SymbolPricePoint>();
  const between: SymbolPricePoint[] = [];
  for (const point of prices) {
    if (point.date > to) continue;
    if (point.date > from) { between.push(point); continue; }
    const key = `${point.symbol}|${point.currency}`;
    const known = newest.get(key);
    if (known === undefined || point.date >= known.date) newest.set(key, point);
  }
  return [...newest.values(), ...between];
}

export interface InvestmentWorth {
  valuation: InvestmentValuation;
  prices: SymbolPricePoint[];
  /** One currency in another on a day; null when only one is in play, or no rates could be had. */
  rates: DayRates | null;
}

/** What investments add on each day from `from` to `to`, with rates for `currencies` over the same days. */
export async function investmentWorth(
  ledger: InvestmentLedger,
  currencies: readonly string[],
  from: string,
  to: string,
  loadRates?: LoadRates
): Promise<InvestmentWorth> {
  const prices = pricesBetween(ledger.prices, from, to);
  const held = [...ledger.events, ...ledger.holdings];
  const needed = ratesNeeded(held, prices);
  const rates = await dayRatesFor(
    [...currencies, ...(needed?.currencies ?? [])],
    needed !== null && needed.from < from ? needed.from : from, to, loadRates
  );
  return { valuation: buildInvestmentValuation(ledger.events, ledger.holdings, prices, rates), prices, rates };
}

/** Said with any balance or net worth that had to go without the prices. */
export const INVESTMENTS_AT_COST =
  'The investments could not be read in full, so they are counted here at what was paid for them, not what they are worth.';
