/**
 * Daily exchange-rate HISTORY, held on the device (owner, 22 Aug: "can we get
 * backdated currency figures by day and hold them somewhere to be referenced
 * against and used for backdated calculations?").
 *
 * SOURCE — the European Central Bank's reference rates, via frankfurter.dev:
 * free, keyless, one HTTPS GET for a whole date range, daily figures back to
 * 4 January 1999. Verified before this was written: a range beginning on a
 * weekend answers from the previous business day, and a full year of one
 * pair is ~7 KB, so the complete history of a currency is a single small
 * request made once.
 *
 * WHY ON-DEVICE AND NOT A SERVER TABLE: the reports that need history run in
 * the desktop edition too, and desktop-reachable code may not import
 * Supabase (see docs/edition-gating.md). A plain fetch plus IndexedDB works
 * identically in both editions, costs no migration, and degrades offline to
 * whatever history the device already holds. The seam is this module's
 * exported functions — a server-backed store could stand behind them later
 * without a caller changing.
 *
 * UNITS — the table speaks the app's one dialect: units of a currency per
 * £1 (the FALLBACK_RATES convention in currency-decimal.ts), GBP the pivot,
 * so A→B is rateOf(B)/rateOf(A) everywhere and no module needs to know
 * which base the provider used.
 *
 * GAPS — the ECB publishes business days only. A weekend or holiday carries
 * the previous business day's rate forward; a date before the table begins
 * carries the earliest rate backward; a date past the newest fetch carries
 * the newest forward. Every surface that shows a figure built on this says
 * the basis out loud — the carrying is a stated policy, not a guess.
 *
 * One rule stands above this table: a rate RECORDED at transfer time (the
 * cross-currency dialog's confirmed conversions) always beats a reference
 * rate — that is the actual money that moved. This history is for VALUATION,
 * never for rewriting recorded transfers.
 */

import { fxDayKey, rateLookup, SERIES_EPOCH, type RateOn } from './fx/referenceRates';
import { enteredRates, rateSource } from './fx/rateSource';
import { enteredByCurrency } from '../utils/enteredRates';

/** Exported from here too, for the content-security guard and the callers that key by day. */
export { fxDayKey, PROVIDER_ORIGIN } from './fx/referenceRates';
export const HISTORICAL_RATES_PROVIDER = 'European Central Bank reference rates';
const DB_NAME = 'reckley-fx-history';
const STORE = 'rates';
const OPEN_TIMEOUT_MS = 10_000;

export interface HistoricalRatesProvenance {
  /** Published, or, with the link off, whatever is kept here: entered by hand, or fetched before. */
  source: 'ecb-history' | 'kept';
  /** The newest rate date the table holds — how fresh the history is. */
  asOf: Date;
}

export interface HistoricalRates {
  rateOn: RateOn;
  provenance: HistoricalRatesProvenance | null;
  /** Currencies asked for that the provider has no series for. */
  unavailable: readonly string[];
}

interface CurrencyHistory {
  currency: string;
  /** First and last date keys the `rates` record spans (inclusive). */
  from: string;
  through: string;
  /** Rate per date key, business days only. */
  rates: Record<string, number>;
}

/* ───────────────────────── storage ─────────────────────────
 * IndexedDB when the browser grants it, a module Map when it does not
 * (private-mode Safari, a torn-down test) — history then lives for the
 * session, which still spares the provider repeat fetches.
 */

const memoryStore = new Map<string, CurrencyHistory>();
let dbPromise: Promise<IDBDatabase | null> | null = null;
let openedDb: IDBDatabase | null = null;

function openDb(): Promise<IDBDatabase | null> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise(resolve => {
    if (typeof indexedDB === 'undefined') {
      resolve(null);
      return;
    }
    const timer = setTimeout(() => resolve(null), OPEN_TIMEOUT_MS);
    try {
      const request = indexedDB.open(DB_NAME, 1);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(STORE)) {
          db.createObjectStore(STORE, { keyPath: 'currency' });
        }
      };
      request.onsuccess = () => {
        clearTimeout(timer);
        openedDb = request.result;
        resolve(request.result);
      };
      request.onerror = () => {
        clearTimeout(timer);
        resolve(null);
      };
    } catch {
      clearTimeout(timer);
      resolve(null);
    }
  });
  return dbPromise;
}

async function readHistory(currency: string): Promise<CurrencyHistory | null> {
  const db = await openDb();
  if (!db) return memoryStore.get(currency) ?? null;
  return new Promise(resolve => {
    try {
      const request = db.transaction(STORE, 'readonly').objectStore(STORE).get(currency);
      request.onsuccess = () => resolve((request.result as CurrencyHistory | undefined) ?? null);
      request.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function writeHistory(history: CurrencyHistory): Promise<void> {
  const db = await openDb();
  if (!db) {
    memoryStore.set(history.currency, history);
    return;
  }
  await new Promise<void>(resolve => {
    try {
      const request = db.transaction(STORE, 'readwrite').objectStore(STORE).put(history);
      request.onsuccess = () => resolve();
      request.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

async function readEveryHistory(): Promise<CurrencyHistory[]> {
  const db = await openDb();
  if (!db) return [...memoryStore.values()];
  return new Promise(resolve => {
    try {
      const request = db.transaction(STORE, 'readonly').objectStore(STORE).getAll();
      request.onsuccess = () => resolve(request.result as CurrencyHistory[]);
      request.onerror = () => resolve([]);
    } catch {
      resolve([]);
    }
  });
}

/**
 * The newest rate held here for each currency, on or before today, and the day
 * it is for. No request is made. One entered by hand stands over a published
 * one for the same day: it is what the person chose to say.
 */
export async function keptRates(today: Date): Promise<Map<string, { rate: number; day: string }>> {
  const byCurrency = new Map((await readEveryHistory()).map(held => [held.currency, held.rates]));
  for (const [currency, rates] of enteredByCurrency(enteredRates())) {
    byCurrency.set(currency, { ...byCurrency.get(currency), ...rates });
  }
  const todayKey = fxDayKey(today);
  const kept = new Map<string, { rate: number; day: string }>();
  for (const [currency, rates] of byCurrency) {
    const day = Object.keys(rates).filter(key => key <= todayKey).sort().at(-1);
    if (day !== undefined) kept.set(currency, { rate: rates[day], day });
  }
  return kept;
}

/* ───────────────────────── fetching ───────────────────────── */

const addDays = (key: string, days: number): string => {
  const [y, m, d] = key.split('-').map(Number);
  const date = new Date(y, m - 1, d + days);
  return fxDayKey(date);
};

const maxKey = (a: string, b: string): string => (a >= b ? a : b);

/**
 * In-flight requests keyed by their span, so two surfaces asking for the same
 * history in the same render burst share one provider call.
 */
const inFlight = new Map<string, Promise<HistoricalRates>>();

/**
 * The history for `currencies` (ISO codes, GBP allowed and answered as 1)
 * covering [from, to]. Cached spans are extended incrementally — the common
 * daily case fetches only the missing tail.
 */
export async function getHistoricalRates(
  currencies: readonly string[],
  from: Date,
  to: Date
): Promise<HistoricalRates> {
  const wanted = [...new Set(currencies.filter(c => c && c !== 'GBP'))].sort();
  const fromKey = maxKey(fxDayKey(from), SERIES_EPOCH);
  const toKey = maxKey(fxDayKey(to), fromKey);
  const linked = await rateSource().isLinked();
  const entered = enteredRates();
  const flightKey = `${wanted.join(',')}|${fromKey}|${toKey}|${linked}|${JSON.stringify(entered)}`;
  const standing = inFlight.get(flightKey);
  if (standing) return standing;

  const flight = (async (): Promise<HistoricalRates> => {
    const histories = new Map<string, CurrencyHistory>();
    const toFetchWhole: string[] = [];
    const toExtend: Array<{ currency: string; fromKey: string }> = [];

    for (const currency of wanted) {
      const held = await readHistory(currency);
      if (!linked) {
        // Nothing may be asked for. What was fetched while it was allowed is
        // still true of the days it covers.
        if (held) histories.set(currency, held);
      } else if (!held || held.from > fromKey) {
        // Nothing, or a hole before what we hold: refetch the whole span
        // (the payload is small enough that backfilling-in-place is not
        // worth the bookkeeping).
        toFetchWhole.push(currency);
      } else {
        histories.set(currency, held);
        if (held.through < toKey) toExtend.push({ currency, fromKey: addDays(held.through, 1) });
      }
    }

    if (toFetchWhole.length > 0) {
      const fetched = await rateSource().history(toFetchWhole, fromKey, toKey);
      if (fetched) {
        for (const currency of toFetchWhole) {
          const rates: Record<string, number> = {};
          for (const [day, byCurrency] of Object.entries(fetched)) {
            if (byCurrency[currency] !== undefined) rates[day] = byCurrency[currency];
          }
          if (Object.keys(rates).length > 0) {
            const history: CurrencyHistory = { currency, from: fromKey, through: toKey, rates };
            histories.set(currency, history);
            await writeHistory(history);
          }
        }
      }
    }

    for (const { currency, fromKey: extendFrom } of toExtend) {
      const held = histories.get(currency);
      if (!held) continue;
      const fetched = await rateSource().history([currency], extendFrom, toKey);
      if (fetched) {
        for (const [day, byCurrency] of Object.entries(fetched)) {
          if (byCurrency[currency] !== undefined) held.rates[day] = byCurrency[currency];
        }
      }
      // `through` advances even when the fetch failed or returned nothing —
      // otherwise an offline day would retry the same span forever. The
      // carry-forward answers the gap either way.
      held.through = toKey;
      await writeHistory(held);
    }

    // What was entered by hand answers for a currency nobody publishes, and,
    // with the link off, for the days after the last one fetched too. While the
    // published rates are being fetched they are not mixed with typed ones.
    const byCurrency = new Map([...histories].map(([currency, history]) => [currency, history.rates]));
    for (const [currency, rates] of enteredByCurrency(entered)) {
      if (!wanted.includes(currency) || (linked && byCurrency.has(currency))) continue;
      byCurrency.set(currency, { ...byCurrency.get(currency), ...rates });
    }

    const unavailable = wanted.filter(c => !byCurrency.has(c));
    let newest: string | null = null;
    for (const rates of byCurrency.values()) {
      for (const day of Object.keys(rates)) {
        if (newest === null || day > newest) newest = day;
      }
    }

    const rateOn = rateLookup(byCurrency);

    return {
      rateOn,
      provenance: newest === null
        ? null
        : (() => {
            const [y, m, d] = newest.split('-').map(Number);
            return { source: linked ? 'ecb-history' as const : 'kept' as const, asOf: new Date(y, m - 1, d) };
          })(),
      unavailable,
    };
  })();

  inFlight.set(flightKey, flight);
  try {
    return await flight;
  } finally {
    inFlight.delete(flightKey);
  }
}

/** Test seam: forget everything held, on-device store included. */
export async function __resetHistoricalRatesForTests(): Promise<void> {
  memoryStore.clear();
  inFlight.clear();
  openedDb?.close();
  openedDb = null;
  dbPromise = null;
  if (typeof indexedDB === 'undefined') return;
  await new Promise<void>(resolve => {
    const request = indexedDB.deleteDatabase(DB_NAME);
    request.onsuccess = () => resolve();
    request.onerror = () => resolve();
    request.onblocked = () => resolve();
  });
}
