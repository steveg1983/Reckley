import { toDecimal } from './decimal';

/**
 * Exchange rates a person has typed in, each with the day it is for.
 *
 * Kept with the ledger's settings, so they are in a backup and go where the
 * ledger goes. A rate is how much of a currency one pound bought, which is how
 * every rate in the app is written, so two currencies are compared through the
 * pound. It is in force from its day until the next one entered for the same
 * currency.
 */
export const ENTERED_RATES_KEY = 'exchangeRates.entered.v1';

export interface EnteredRate {
  /** ISO code. Never GBP, which is always 1. */
  currency: string;
  /** YYYY-MM-DD. */
  day: string;
  /** Units of the currency for £1, as text so nothing is lost in keeping it. */
  perPound: string;
}

const CODE = /^[A-Z]{3}$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const FIGURE = /^\d{1,9}(\.\d{1,10})?$/;

/** The figure as it will be kept, or null when it is not a rate. */
export function readRate(typed: string): string | null {
  const text = typed.trim().replace(/,/g, '');
  if (!FIGURE.test(text)) return null;
  const rate = toDecimal(text);
  return rate.isZero() ? null : rate.toString();
}

const newestFirst = (a: EnteredRate, b: EnteredRate): number =>
  a.day === b.day ? (a.currency < b.currency ? -1 : 1) : a.day < b.day ? 1 : -1;

/** What is stored, newest day first. One that cannot be read is left out. */
export function parseEnteredRates(raw: string | null): EnteredRate[] {
  if (raw === null) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return [];
  }
  if (!Array.isArray(parsed)) return [];
  const rates: EnteredRate[] = [];
  for (const entry of parsed as unknown[]) {
    if (typeof entry !== 'object' || entry === null) continue;
    const { currency, day, perPound } = entry as Record<string, unknown>;
    if (typeof currency !== 'string' || !CODE.test(currency) || currency === 'GBP') continue;
    if (typeof day !== 'string' || !DAY.test(day) || typeof perPound !== 'string') continue;
    const rate = readRate(perPound);
    if (rate !== null) rates.push({ currency, day, perPound: rate });
  }
  return rates.sort(newestFirst);
}

/** The list without this currency's rate for this day. */
export function withoutRate(rates: readonly EnteredRate[], currency: string, day: string): EnteredRate[] {
  return rates.filter(rate => rate.currency !== currency || rate.day !== day);
}

/** The list with this rate in it, in place of any for the same currency and day. */
export function withRate(rates: readonly EnteredRate[], rate: EnteredRate): EnteredRate[] {
  return [...withoutRate(rates, rate.currency, rate.day), rate].sort(newestFirst);
}

/** Each currency's rates by day, as the rates history keeps its own. */
export function enteredByCurrency(rates: readonly EnteredRate[]): Map<string, Record<string, number>> {
  const byCurrency = new Map<string, Record<string, number>>();
  for (const { currency, day, perPound } of rates) {
    byCurrency.set(currency, { ...byCurrency.get(currency), [day]: Number(perPound) });
  }
  return byCurrency;
}
