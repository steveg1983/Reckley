/**
 * What a transaction in another currency is worth in the person's own, on the
 * day it happened: the browser's rule (`src/hooks/useFlowConvert`), from the
 * same published rates, for the server surfaces that quote a budget.
 *
 * Answers undefined when the rates cannot be had, or are slow. The budgets then
 * leave those rows out and say so. They are never added in as they stand, which
 * is what counted a dollar as a pound until 30 December 2026.
 */

import { fetchRange, fxDayKey, rateLookup, SERIES_EPOCH, type RateOn } from '../../src/services/fx/referenceRates.js';
import type { DayRates } from '../../src/services/investments/priceConversion.js';
import type { FlowFactorResolver } from '../../src/utils/incomeExpense.js';
import { toDecimal } from '../../src/utils/decimal.js';

/** The rates for these currencies over a span, or null when there are none to be had. */
export type LoadRates = (currencies: readonly string[], from: Date, to: Date) => Promise<RateOn | null>;

/** A quarter-hourly job and a widget cannot wait on somebody else's server. */
const RATES_WAIT_MS = 8_000;
/** Rates are published once a working day, and one server answers many people. */
const KEPT_FOR_MS = 60 * 60 * 1000;
const kept = new Map<string, { at: number; rateOn: RateOn }>();

const loadPublishedRates: LoadRates = async (currencies, from, to) => {
  const wanted = [...new Set(currencies)].filter(currency => currency !== 'GBP').sort();
  const fromKey = fxDayKey(from) > SERIES_EPOCH ? fxDayKey(from) : SERIES_EPOCH;
  const key = `${wanted.join(',')}|${fromKey}|${fxDayKey(to)}`;
  const held = kept.get(key);
  if (held && Date.now() - held.at < KEPT_FOR_MS) return held.rateOn;
  const days = await fetchRange(wanted, fromKey, fxDayKey(to), AbortSignal.timeout(RATES_WAIT_MS));
  if (days === null) return null;
  const byCurrency = new Map<string, Record<string, number>>(wanted.map(currency => [currency, {}]));
  for (const [day, rates] of Object.entries(days)) {
    for (const [currency, rate] of Object.entries(rates)) {
      const own = byCurrency.get(currency);
      if (own) own[day] = rate;
    }
  }
  const rateOn = rateLookup(byCurrency);
  kept.clear();
  kept.set(key, { at: Date.now(), rateOn });
  return rateOn;
};

export async function flowConvertFor(
  accounts: ReadonlyArray<{ id: string; currency: string }>,
  displayCurrency: string,
  from: Date,
  to: Date,
  loadRates: LoadRates = loadPublishedRates
): Promise<FlowFactorResolver | undefined> {
  const currencyOf = new Map(accounts.map(account => [account.id, account.currency]));
  const foreign = [...new Set(currencyOf.values())].filter(currency => currency !== displayCurrency);
  if (foreign.length === 0) return undefined;
  const rateOn = await loadRates([...foreign, displayCurrency], from, to);
  if (rateOn === null) return undefined;
  return row => {
    const currency = currencyOf.get(row.accountId);
    if (currency === undefined || currency === displayCurrency) return null;
    const date = new Date(row.date);
    // Units per pound on both sides, as everywhere in the app.
    const perPoundFrom = rateOn(date, currency);
    const perPoundTo = rateOn(date, displayCurrency);
    return perPoundFrom && perPoundTo ? toDecimal(perPoundTo).dividedBy(toDecimal(perPoundFrom)) : null;
  };
}

/** Local midday: the published rates are read by a date's local day. */
const middayOf = (day: string): Date => new Date(`${day}T12:00:00`);

/**
 * The browser's `usePriceRates` for the server: one currency in another on a
 * day, from `from` onwards. Null when there is only one currency, or no rates.
 */
export async function dayRatesFor(
  currencies: readonly string[],
  from: string,
  to: string,
  loadRates: LoadRates = loadPublishedRates
): Promise<DayRates | null> {
  const wanted = [...new Set(currencies)];
  if (wanted.length < 2) return null;
  const rateOn = await loadRates(wanted, middayOf(from), middayOf(to));
  if (rateOn === null) return null;
  return (source, target, day) => {
    const date = middayOf(day);
    const perPoundFrom = rateOn(date, source);
    const perPoundTo = rateOn(date, target);
    return perPoundFrom && perPoundTo ? toDecimal(perPoundTo).dividedBy(toDecimal(perPoundFrom)) : null;
  };
}
