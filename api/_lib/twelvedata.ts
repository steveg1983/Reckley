import { majorCurrencyOf } from './minorUnits.js';
import type { SymbolMatch } from './quotes.js';

/**
 * TWELVE DATA, for symbol search only.
 *
 * ─ WHY A SECOND PROVIDER AT ALL ────────────────────────────────────────────
 *
 * Yahoo's search is unkeyed, and it rate-limits by IP. A Vercel function shares
 * its egress IP with other customers, so the limit we hit is one we did not
 * spend — measured on 15 August: 429 from BOTH hosts and from Yahoo's own crumb
 * endpoint, while the app was making a handful of calls a day behind a 300ms
 * debounce and an hour of CDN cache.
 *
 * A key is the fix, not a bigger allowance: quota attached to US rather than to
 * whichever address the function happened to land on.
 *
 * ─ THE THING THAT MATTERS MOST HERE: SYMBOL FORMAT ─────────────────────────
 *
 * A symbol picked in search is stored on the holding and later priced by the
 * YAHOO quote path (`fetchQuote`, and the nightly cron). So a search result has
 * to be expressed in Yahoo's dialect or the holding silently never prices —
 * which is a worse outcome than search being down, because it looks like it
 * worked.
 *
 * Twelve Data answers `{ symbol: 'SHEL', exchange: 'LSE' }` where Yahoo wants
 * `SHEL.L`. `EXCHANGE_SUFFIX` is that translation, and it is deliberately a
 * SHORT list of exchanges this app's users actually hold rather than a complete
 * one: a wrong suffix produces a symbol that looks right and never prices.
 *
 * An unmapped exchange is DROPPED rather than returned. Offering somebody a
 * result that cannot price is the same offence as a dead toggle — it accepts
 * the choice and quietly fails afterwards. Both forms stay typeable by hand, so
 * dropping a result never blocks recording a holding.
 */

/** Twelve Data exchange (or MIC) → the suffix Yahoo wants. '' means none. */
const EXCHANGE_SUFFIX: Readonly<Record<string, string>> = {
  // The ones this app's users hold. US first: Yahoo takes these bare.
  NASDAQ: '',
  NYSE: '',
  'NYSE AMERICAN': '',
  'NYSE ARCA': '',
  BATS: '',
  OTC: '',
  // UK — the reason for the whole exercise.
  LSE: '.L',
  XLON: '.L',
  'LONDON STOCK EXCHANGE': '.L',
  // Ireland and the near continent, which a UK holder reaches often enough.
  // By MARKET CODE only: "Euronext" is six exchanges with six suffixes, and
  // reading the name as Paris gave an Amsterdam share a symbol nobody prices.
  XPAR: '.PA',
  XAMS: '.AS',
  XBRU: '.BR',
  XDUB: '.IR',
  XLIS: '.LS',
  XETR: '.DE',
  XETRA: '.DE',
  FSX: '.F',
  SIX: '.SW',
  XSWX: '.SW',
  XMIL: '.MI',
  BME: '.MC',
  // The Nordics and central Europe, by market code: "OMX" and "PSE" are names
  // more than one exchange goes by. Each suffix was priced on Yahoo in its own
  // currency on 26 December 2026. Bucharest is absent because this search
  // answered with no Romanian listings to translate.
  XCSE: '.CO',
  XSTO: '.ST',
  XOSL: '.OL',
  XHEL: '.HE',
  XICE: '.IC',
  XWBO: '.VI',
  XWAR: '.WA',
  XPRA: '.PR',
  XBUD: '.BD',
  // Further afield, where the mapping is unambiguous.
  TSX: '.TO',
  XTSE: '.TO',
  ASX: '.AX',
  XASX: '.AX',
  TSE: '.T',
  XTKS: '.T',
  HKEX: '.HK',
  XHKG: '.HK',
  XSES: '.SI',
  XSHG: '.SS',
  XSHE: '.SZ',
  XNSE: '.NS',
  XBOM: '.BO',
  XNZE: '.NZ',
  XJSE: '.JO',
  XTAE: '.TA',
  BVMF: '.SA',
  XMEX: '.MX'
  // Not Korea: one market code there covers two boards with two suffixes (.KS
  // and .KQ), and a guess between them is a symbol nobody prices.
};

interface TwelveDataRow {
  symbol?: unknown;
  instrument_name?: unknown;
  exchange?: unknown;
  mic_code?: unknown;
  instrument_type?: unknown;
  currency?: unknown;
  country?: unknown;
}

const asString = (value: unknown): string =>
  typeof value === 'string' ? value.trim() : '';

/**
 * The Yahoo-dialect symbol for a Twelve Data row, or null when this app cannot
 * price it. Exported for the test that pins the translation, because a wrong
 * suffix is invisible until a price fails to arrive weeks later.
 */
export function toYahooSymbol(row: {
  symbol: string;
  exchange: string;
  micCode: string;
}): string | null {
  const listed = row.symbol.trim().toUpperCase();
  if (listed === '') return null;

  // The market code first: it names one exchange, where a name can cover many.
  const suffix = EXCHANGE_SUFFIX[row.micCode.trim().toUpperCase()]
    ?? EXCHANGE_SUFFIX[row.exchange.trim().toUpperCase()];
  if (suffix === undefined) return null; // unmapped: cannot price it, so do not offer it

  // Already carries its suffix (some feeds do): leave it alone rather than
  // appending a second one.
  if (suffix !== '' && listed.endsWith(suffix)) return listed;
  if (!listed.includes('.')) return `${listed}${suffix}`;

  // A share class. Twelve Data writes `BRK.B` and `BT.A`; Yahoo writes `BRK-B`
  // and `BT-A.L`. Any other dotted form (preference shares, units) has no
  // translation anybody has checked, so it is not offered.
  const shareClass = /^([A-Z0-9]+)\.([A-Z])$/.exec(listed);
  return shareClass === null ? null : `${shareClass[1]}-${shareClass[2]}${suffix}`;
}

/** Yahoo's `BRK-B` as Twelve Data's `BRK.B`. Anything else, `BTC-USD` included, unchanged. */
const toTwelveDataTicker = (ticker: string): string =>
  ticker.replace(/^([A-Z0-9]+)-([A-Z])$/, '$1.$2');

const YAHOO_SUFFIXES: ReadonlySet<string> = new Set(
  Object.values(EXCHANGE_SUFFIX).filter((suffix) => suffix !== '')
);

/**
 * What to ask Twelve Data for when a person types a ticker the way this app
 * shows one. It knows Vodafone as `VOD`; asked for `VOD.L` it finds nothing.
 */
function toTwelveDataQuery(typed: string): string {
  const upper = typed.toUpperCase();
  const dot = upper.lastIndexOf('.');
  if (dot > 0 && YAHOO_SUFFIXES.has(upper.slice(dot))) {
    return toTwelveDataTicker(upper.slice(0, dot));
  }
  const ticker = toTwelveDataTicker(upper);
  return ticker === upper ? typed : ticker;
}

/** Rows asked for, and rows shown. More are asked for than shown because the
 *  first ten answers for a large Hong Kong company are nearly all warrants. */
const SEARCH_ROWS_ASKED = 60;
const SEARCH_ROWS_SHOWN = 12;

/** The exact ticker typed, then everything else, then warrants. */
const searchRank = (match: SymbolMatch, typed: string): number => {
  if (match.symbol === typed.toUpperCase()) return 0;
  return match.type.toLowerCase().includes('warrant') ? 2 : 1;
};

/** Names arrive escaped for HTML ("M&amp;G"), and React would show that as it is. */
const plainName = (name: string): string =>
  name.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"')
    .replace(/&#0?39;|&apos;/g, "'").replace(/&amp;/g, '&');

export interface TwelveDataOptions {
  apiKey: string;
  fetchImpl?: typeof fetch;
  signal?: AbortSignal;
}

/**
 * Ticker/name lookup through Twelve Data.
 *
 * Throws on an unusable response for the same reason the Yahoo path does:
 * "nothing matched" and "the lookup is broken" are different answers, and
 * telling somebody their real ticker does not exist is the worse of the two.
 */
export async function searchSymbolsTwelveData(
  query: string,
  options: TwelveDataOptions
): Promise<SymbolMatch[]> {
  const trimmed = query.trim();
  if (trimmed === '') return [];

  const doFetch = options.fetchImpl ?? fetch;
  const url =
    'https://api.twelvedata.com/symbol_search' +
    `?symbol=${encodeURIComponent(toTwelveDataQuery(trimmed))}` +
    `&outputsize=${SEARCH_ROWS_ASKED}`;

  // The key goes in a HEADER, never the query string: Vercel logs full URLs,
  // and a key in a log is a key that has leaked.
  const response = await doFetch(url, {
    headers: { Authorization: `apikey ${options.apiKey}`, Accept: 'application/json' },
    signal: options.signal
  });

  if (!response.ok) {
    const failure = new Error(`upstream returned ${response.status}`) as Error & {
      upstreamStatus?: number;
    };
    failure.upstreamStatus = response.status;
    throw failure;
  }

  const body: unknown = await response.json();
  if (typeof body !== 'object' || body === null) return [];

  // Twelve Data answers 200 with `{ code, message }` for a bad key or an
  // exhausted plan. A 200 that is really an error must not read as "no
  // results" — that is the shape that tells somebody their ticker is fictional.
  const asRecord = body as { code?: unknown; message?: unknown; data?: unknown };
  if (typeof asRecord.code === 'number' && asRecord.code >= 400) {
    const failure = new Error(
      asString(asRecord.message) || `upstream returned ${asRecord.code}`
    ) as Error & { upstreamStatus?: number };
    failure.upstreamStatus = asRecord.code;
    throw failure;
  }

  const rows = Array.isArray(asRecord.data) ? asRecord.data : [];
  const matches: SymbolMatch[] = [];

  for (const entry of rows) {
    if (typeof entry !== 'object' || entry === null) continue;
    const row = entry as TwelveDataRow;

    const symbol = toYahooSymbol({
      symbol: asString(row.symbol),
      exchange: asString(row.exchange),
      micCode: asString(row.mic_code)
    });
    if (symbol === null) continue;

    matches.push({
      symbol,
      name: plainName(asString(row.instrument_name)) || symbol,
      exchange: asString(row.exchange),
      type: asString(row.instrument_type),
      ...(asString(row.currency) === '' ? {} : { currency: majorCurrencyOf(asString(row.currency)) })
    });
  }

  return matches
    .sort((a, b) => searchRank(a, trimmed) - searchRank(b, trimmed))
    .slice(0, SEARCH_ROWS_SHOWN);
}

/**
 * A PRICE from Twelve Data, for symbols that carry no exchange suffix.
 *
 * ─ WHY ONLY UNSUFFIXED SYMBOLS ─────────────────────────────────────────────
 *
 * Yahoo reports LSE equities in PENCE and labels them `GBp`, and `fetchQuote`
 * divides by a hundred on that label. Whether Twelve Data does the same — and
 * more importantly whether it LABELS pence as pence — cannot be established
 * from the documentation, and a provider that returns 3277.5 while calling it
 * `GBP` would make every UK holding a hundred times too valuable, silently, in
 * a ledger measured in millions.
 *
 * So this handles the case where that question does not arise: a bare `AAPL`
 * with no suffix, priced in USD. Everything with a suffix — `.L`, `.DE`, `.TO`
 * — stays on Yahoo, which this app has already reconciled against real
 * statements.
 *
 * That is not a permanent answer, it is the honest one until somebody prices a
 * known UK share through both and compares. When that is done, the guard is one
 * condition in `fetchQuoteVia`.
 *
 * ─ THE UNIT IS STILL READ FROM THE RESPONSE ────────────────────────────────
 *
 * Not assumed to be major. The caller passes what this returns through the
 * same `MINOR_UNIT_CURRENCIES` table Yahoo's answers go through, so a provider
 * that does say `GBp` is handled correctly the moment the suffix guard is
 * lifted.
 */
export interface TwelveDataQuote {
  symbol: string;
  price: string;
  currency: string;
  previousClose?: string;
  name?: string;
  asOf: string;
}

const asNumericString = (value: unknown): string | null => {
  if (typeof value !== 'string' && typeof value !== 'number') return null;
  const text = String(value).trim();
  if (text === '' || !Number.isFinite(Number(text))) return null;
  return text;
};

/** True when a symbol names no exchange, i.e. Yahoo's bare US form. */
export function isUnsuffixedSymbol(symbol: string): boolean {
  return !symbol.includes('.');
}

/**
 * Yahoo suffix → the `exchange` parameter Twelve Data prices it under.
 *
 * ONE entry, deliberately. The owner upgraded to the Grow plan on 16 August
 * and verified LSE by hand: `symbol=VOD&exchange=LSE` answered with
 * `"currency":"GBp"` — pence, correctly labelled, so the existing
 * MINOR_UNIT_CURRENCIES table converts it with no special case. That curl is
 * the ONLY exchange that has been exercised, so it is the only one routed;
 * every other suffix stays on Yahoo until someone prices a known share
 * through both the same way. A wrong entry here is a symbol priced on the
 * wrong exchange, which can look plausible for weeks.
 */
const SUFFIX_TO_EXCHANGE: Readonly<Record<string, string>> = {
  '.L': 'LSE',
};

/**
 * A fund named by its Morningstar code, `0P0000AAAA`.
 *
 * NEVER ROUTED. Twelve Data labels a London-listed fund `GBp` and quotes it in
 * POUNDS, so the pence table divides a right price by a hundred. Found on 26
 * December, when UK funds came back at a hundredth of the price Yahoo
 * and the fund manager both gave; its own symbol list carries the same label.
 * London shares and ETFs are labelled correctly and stay routed. Yahoo's label
 * on these is right, and a fund it will not answer for is a price missing,
 * which is better than a price wrong.
 */
const FUND_CODE = /^0P[0-9A-Z]{8}$/;

/**
 * The request Twelve Data needs for a Yahoo-dialect symbol, or null when this
 * app has not verified that translation.
 *
 * `VOD.L` becomes `{ symbol: 'VOD', exchange: 'LSE' }` — Twelve Data does not
 * speak the suffix form for quotes; the owner's first curl with `VOD.L`
 * failed where `VOD&exchange=LSE` answered.
 */
export function toTwelveDataQuoteRequest(
  yahooSymbol: string
): { symbol: string; exchange?: string } | null {
  if (isUnsuffixedSymbol(yahooSymbol)) return { symbol: toTwelveDataTicker(yahooSymbol) };
  const dot = yahooSymbol.lastIndexOf('.');
  const exchange = SUFFIX_TO_EXCHANGE[yahooSymbol.slice(dot)];
  if (exchange === undefined) return null;
  const base = yahooSymbol.slice(0, dot);
  if (base === '' || FUND_CODE.test(base)) return null;
  return { symbol: toTwelveDataTicker(base), exchange };
}

export async function fetchQuoteTwelveData(
  symbol: string,
  options: TwelveDataOptions
): Promise<TwelveDataQuote | null> {
  const doFetch = options.fetchImpl ?? fetch;
  // The SYMBOL STAYS IN YAHOO'S DIALECT on the way out. The caller keys its
  // maps by what it asked for (`VOD.L`), and the nightly cron stores prices
  // against the same form — a quote answering under a different name would
  // simply never land on its holding.
  const request = toTwelveDataQuoteRequest(symbol);
  if (request === null) return null;
  const url = `https://api.twelvedata.com/quote?symbol=${encodeURIComponent(request.symbol)}`
    + (request.exchange === undefined ? '' : `&exchange=${encodeURIComponent(request.exchange)}`);

  const response = await doFetch(url, {
    headers: { Authorization: `apikey ${options.apiKey}`, Accept: 'application/json' },
    signal: options.signal
  });

  if (!response.ok) {
    const failure = new Error(`upstream returned ${response.status}`) as Error & {
      upstreamStatus?: number;
    };
    failure.upstreamStatus = response.status;
    throw failure;
  }

  const body: unknown = await response.json();
  if (typeof body !== 'object' || body === null) return null;

  // A 200 carrying `{ code, message }` is a failure — a bad key, or the daily
  // ceiling. Reading it as "no price" would show a stale figure as current.
  const row = body as {
    code?: unknown; message?: unknown; symbol?: unknown; name?: unknown;
    close?: unknown; previous_close?: unknown; currency?: unknown; datetime?: unknown;
  };
  if (typeof row.code === 'number' && row.code >= 400) {
    const failure = new Error(
      asString(row.message) || `upstream returned ${row.code}`
    ) as Error & { upstreamStatus?: number };
    failure.upstreamStatus = row.code;
    throw failure;
  }

  const price = asNumericString(row.close);
  const currency = asString(row.currency);
  // No price or no currency is NOT an error to report as a price of zero.
  if (price === null || currency === '') return null;

  const previous = asNumericString(row.previous_close);
  const day = asString(row.datetime);

  return {
    symbol,
    price,
    currency,
    ...(previous === null ? {} : { previousClose: previous }),
    ...(asString(row.name) === '' ? {} : { name: plainName(asString(row.name)) }),
    // `datetime` is the exchange's day for an EOD quote. Kept as an ISO
    // instant, as QuoteSuccess.asOf promises.
    asOf: day === '' ? new Date().toISOString() : new Date(`${day}T00:00:00Z`).toISOString()
  };
}
