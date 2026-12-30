/**
 * The published daily exchange rates: where they come from, and what the rate
 * was on a day. No storage, so the browser (`historicalRatesService`, which keeps
 * them on the device) and the server (`api/_lib/flow-rates`) read one rule.
 *
 * Units of a currency per £1, business days only. A weekend or a holiday carries
 * the business day before it; a day before the series begins takes the first
 * rate, and one past its end the last.
 */

/**
 * Exported so the CSP guard (connectSrcCoversFetchOrigins.test.ts) can assert
 * the ORIGIN THE CODE ACTUALLY FETCHES is allowed by both content-security
 * policies — swapping providers here without updating them fails a named test
 * instead of silently degrading every production report.
 */
export const PROVIDER_ORIGIN = 'https://api.frankfurter.dev';
/** The first date the ECB series exists for. */
export const SERIES_EPOCH = '1999-01-04';

/** Units of `currency` per £1 on `date`; null when there is no data for it at all. */
export type RateOn = (date: Date, currency: string) => number | null;

export function fxDayKey(date: Date): string {
  const month = `${date.getMonth() + 1}`.padStart(2, '0');
  const day = `${date.getDate()}`.padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}

interface RangeResponse {
  rates?: Record<string, Record<string, number>>;
}

/** Every published rate in a span, by day and then currency; null when it cannot be had. */
export async function fetchRange(
  currencies: readonly string[],
  fromKey: string,
  toKey: string,
  signal?: AbortSignal
): Promise<Record<string, Record<string, number>> | null> {
  try {
    const symbols = currencies.join(',');
    const url = `${PROVIDER_ORIGIN}/v1/${fromKey}..${toKey}?base=GBP&symbols=${symbols}`;
    const response = await (signal ? fetch(url, { signal }) : fetch(url));
    if (!response.ok) return null;
    const body = (await response.json()) as RangeResponse;
    return body.rates ?? null;
  } catch {
    return null;
  }
}

/** Reads a day's rate out of each currency's rates by day. */
export function rateLookup(byCurrency: ReadonlyMap<string, Readonly<Record<string, number>>>): RateOn {
  const daysOf = new Map([...byCurrency].map(([currency, rates]) => [currency, Object.keys(rates).sort()]));
  return (date, currency) => {
    if (currency === 'GBP') return 1;
    const rates = byCurrency.get(currency);
    const keys = daysOf.get(currency);
    if (!rates || !keys || keys.length === 0) return null;
    const wantedKey = fxDayKey(date);
    // Binary search for the newest key ≤ wantedKey.
    let lo = 0;
    let hi = keys.length - 1;
    if (wantedKey < keys[0]) return rates[keys[0]];
    if (wantedKey >= keys[hi]) return rates[keys[hi]];
    while (lo < hi) {
      const mid = Math.ceil((lo + hi) / 2);
      if (keys[mid] <= wantedKey) lo = mid;
      else hi = mid - 1;
    }
    return rates[keys[lo]];
  };
}
