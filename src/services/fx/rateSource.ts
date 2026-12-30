import { ENTERED_RATES_KEY, parseEnteredRates, type EnteredRate } from '../../utils/enteredRates';
import { preferences } from '../preferencesService';
import { fetchRange, PROVIDER_ORIGIN } from './referenceRates';

/**
 * Where exchange rates come from in this edition, and whether they may be
 * fetched at all.
 *
 * In a browser they are fetched, as they always have been. In a desktop window
 * the shell fetches them, and only while the person has the link switched on
 * (owner, 30 December 2026: off by default, asked before it is switched on). The
 * window installs its own source as it starts: see `desktop/shellRates.ts`.
 *
 * With the link off, or with no answer, the figures come from what is already
 * here: rates entered by hand and any fetched before.
 */
export type RateTable = Record<string, number>;

export interface RateSource {
  /** Whether rates may be fetched just now. */
  isLinked(): Promise<boolean>;
  /** Today, for about 160 currencies; units per £1. */
  latest(): Promise<RateTable | null>;
  /** Today, as the European Central Bank publishes it. */
  latestReference(): Promise<RateTable | null>;
  /** Every published day in a span, by day and then currency. */
  history(currencies: readonly string[], from: string, to: string): Promise<Record<string, RateTable> | null>;
}

/** Exported for the content-security guard. */
export const BROAD_ORIGIN = 'https://api.exchangerate-api.com';

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** The `rates` of an answer from either service; null when it is not one. */
export function ratesIn(body: unknown): RateTable | null {
  if (!isRecord(body) || !isRecord(body.rates)) return null;
  const rates: RateTable = {};
  for (const [currency, rate] of Object.entries(body.rates)) {
    if (typeof rate === 'number' && rate > 0) rates[currency] = rate;
  }
  return Object.keys(rates).length > 0 ? rates : null;
}

async function fetchTable(address: string): Promise<RateTable | null> {
  const response = await fetch(address);
  return response.ok ? ratesIn(await response.json()) : null;
}

const browserSource: RateSource = {
  isLinked: () => Promise.resolve(true),
  latest: () => fetchTable(`${BROAD_ORIGIN}/v4/latest/GBP`),
  latestReference: () => fetchTable(`${PROVIDER_ORIGIN}/v1/latest?base=GBP`),
  history: (currencies, from, to) => fetchRange(currencies, from, to)
};

let source: RateSource = browserSource;
let version = 0;
const listeners = new Set<() => void>();

export const rateSource = (): RateSource => source;

/** The rates in force have changed: everything built on them asks again. */
export function ratesChanged(): void {
  version += 1;
  listeners.forEach(listener => listener());
}

/** Used by a window with a shell; null puts the browser's own back. */
export function installRateSource(next: RateSource | null): void {
  source = next ?? browserSource;
  ratesChanged();
}

export const ratesVersion = (): number => version;

export function subscribeToRates(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** The rates entered by hand in this ledger. */
export const enteredRates = (): EnteredRate[] => parseEnteredRates(preferences.getItem(ENTERED_RATES_KEY));

export function saveEnteredRates(rates: readonly EnteredRate[]): void {
  if (rates.length === 0) preferences.removeItem(ENTERED_RATES_KEY);
  else preferences.setItem(ENTERED_RATES_KEY, JSON.stringify(rates));
  ratesChanged();
}
