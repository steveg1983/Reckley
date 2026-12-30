import { Decimal, toDecimal } from './decimal';
import type { DecimalInstance } from './decimal';
import { formatDecimal } from './decimal-format';
import { keptRates } from '../services/historicalRatesService';
import { rateSource, ratesVersion } from '../services/fx/rateSource';

const currencyLogger = typeof console !== 'undefined' ? console : { log: () => {}, warn: () => {}, error: () => {} };

// Currency conversion utilities with Decimal.js
interface ExchangeRates {
  [key: string]: number;
}

/**
 * Where the rates in hand came from.
 *
 * This used to be unknowable from outside, and that was the honesty gap: a
 * failed fetch fell back to a hardcoded table of approximate rates and every
 * converted total went on reading exactly as if it were live. A figure derived
 * from a guess and a figure derived from a quote looked identical.
 */
export type RatesSource =
  /**
   * Today's ECB reference rates — the SAME provider every historical figure
   * converts at, overlaid on the api record below. Preferred (Design, 24 Aug
   * §1): the net-worth chart's last point valued a day at the ECB while the
   * closing snapshot valued the same day at exchangerate-api, and the two
   * quoted £106 apart. One day, one provider.
   */
  | 'ecb'
  /** A live quote from the provider named in {@link RATES_PROVIDER}. */
  | 'api'
  /** Held here already: entered by hand, or fetched on an earlier day. */
  | 'kept'
  /** The hardcoded approximations below: nothing fetched, and nothing held. */
  | 'fallback';

export interface RatesProvenance {
  source: RatesSource;
  /** When these rates were obtained, or the day they are for when they were held. */
  asOf: Date;
  /** With 'kept' rates: the day each held one is for. The rest are approximations. */
  keptDays?: ReadonlyMap<string, string>;
  /** The person has the fetching of rates switched off (the desktop edition). */
  linkOff?: boolean;
}

/**
 * What to say of these rates for these currencies. A table that was held rather
 * than fetched is only as good as its worst entry in use: one currency with no
 * rate of its own makes the figure approximate, and the oldest day is its date.
 */
export function provenanceFor(provenance: RatesProvenance, currencies: Iterable<string>): RatesProvenance {
  const { keptDays, source, linkOff, asOf } = provenance;
  if (source !== 'kept' || keptDays === undefined) return provenance;
  let oldest: string | null = null;
  for (const currency of currencies) {
    if (currency === 'GBP') continue;
    const day = keptDays.get(currency);
    if (day === undefined) return { source: 'fallback', asOf, linkOff };
    if (oldest === null || day < oldest) oldest = day;
  }
  return oldest === null ? provenance : { ...provenance, asOf: new Date(`${oldest}T12:00:00`) };
}

/** Named, because a converted figure should be able to say who quoted it. */
export const RATES_PROVIDER = 'exchangerate-api.com';

// Cache exchange rates for 1 hour
let ratesCache: {
  rates: ExchangeRates;
  timestamp: number;
  provenance: RatesProvenance;
  /** `ratesVersion()` when these were read: a changed rate makes them stale at once. */
  version: number;
} | null = null;

const CACHE_DURATION = 60 * 60 * 1000; // 1 hour in milliseconds

/**
 * How long a FALLBACK is held before trying the provider again.
 *
 * Deliberately far shorter than {@link CACHE_DURATION}. Caching a failure for a
 * full hour means one dropped request leaves every total in the app labelled
 * "approximate" long after the network came back — the warning stops being
 * information and becomes furniture, which is how a real one gets ignored. Five
 * minutes retries soon enough to clear itself, and rarely enough that a genuinely
 * offline desktop is not retrying on every render.
 */
const FALLBACK_CACHE_DURATION = 5 * 60 * 1000;

/**
 * Approximate rates, used only when the provider cannot be reached.
 *
 * These are a fixed table. They are wrong the day after they were written and
 * they get wronger; the only thing that makes them acceptable is that every
 * total computed from them says so. See {@link getRatesProvenance}.
 */
const FALLBACK_RATES: ExchangeRates = {
  GBP: 1,
  USD: 1.27,
  EUR: 1.17,
  CAD: 1.71,
  AUD: 1.92,
  JPY: 189.50,
  CHF: 1.12,
  CNY: 9.19,
  INR: 105.85,
  NZD: 2.09,
  // The rest from the ECB's figures for 24 December 2026.
  DKK: 8.93,
  NOK: 12.74,
  SEK: 13.42,
  ISK: 162.21,
  PLN: 5.28,
  CZK: 29.26,
  HUF: 436.68,
  RON: 6.39,
  HKD: 10.01,
  SGD: 1.66,
  ZAR: 22.68,
  MXN: 25.47,
  KRW: 1705.15,
  ILS: 4.22,
  BRL: 7.22,
};

/**
 * Every currency the app offers, in the order it offers them: the common ones,
 * the rest of Europe, then further afield.
 *
 * THE ONE LIST. Settings kept its own until 26 December 2026 and the two had
 * drifted: one had no New Zealand dollar, the other no Mexican peso, so a
 * person could choose a currency on one screen that the other did not have.
 *
 * A currency belongs here only if the European Central Bank publishes a daily
 * rate for it, because that is what values a past day (historicalRatesService).
 * Luxembourg, France, Germany, Belgium and the rest of the euro area are EUR.
 *
 * The symbol is the code itself wherever the everyday one is shared: `kr` is
 * four countries' money.
 */
export const supportedCurrencies = [
  { code: 'GBP', name: 'British Pound', symbol: '£' },
  { code: 'USD', name: 'US Dollar', symbol: '$' },
  { code: 'EUR', name: 'Euro', symbol: '€' },
  { code: 'CHF', name: 'Swiss Franc', symbol: 'CHF' },
  { code: 'DKK', name: 'Danish Krone', symbol: 'DKK' },
  { code: 'NOK', name: 'Norwegian Krone', symbol: 'NOK' },
  { code: 'SEK', name: 'Swedish Krona', symbol: 'SEK' },
  { code: 'ISK', name: 'Icelandic Króna', symbol: 'ISK' },
  { code: 'PLN', name: 'Polish Złoty', symbol: 'PLN' },
  { code: 'CZK', name: 'Czech Koruna', symbol: 'CZK' },
  { code: 'HUF', name: 'Hungarian Forint', symbol: 'HUF' },
  { code: 'RON', name: 'Romanian Leu', symbol: 'RON' },
  { code: 'CAD', name: 'Canadian Dollar', symbol: '$' },
  { code: 'AUD', name: 'Australian Dollar', symbol: '$' },
  { code: 'NZD', name: 'New Zealand Dollar', symbol: '$' },
  { code: 'JPY', name: 'Japanese Yen', symbol: '¥' },
  { code: 'CNY', name: 'Chinese Yuan', symbol: '¥' },
  { code: 'HKD', name: 'Hong Kong Dollar', symbol: 'HKD' },
  { code: 'SGD', name: 'Singapore Dollar', symbol: 'SGD' },
  { code: 'KRW', name: 'South Korean Won', symbol: 'KRW' },
  { code: 'INR', name: 'Indian Rupee', symbol: '₹' },
  { code: 'ZAR', name: 'South African Rand', symbol: 'ZAR' },
  { code: 'ILS', name: 'Israeli Shekel', symbol: 'ILS' },
  { code: 'BRL', name: 'Brazilian Real', symbol: 'BRL' },
  { code: 'MXN', name: 'Mexican Peso', symbol: 'MXN' },
];

export const currencySymbols: Record<string, string> = Object.fromEntries(
  supportedCurrencies.map(({ code, symbol }) => [code, symbol])
);

// Get currency symbol
export function getCurrencySymbol(currency: string): string {
  return currencySymbols[currency] || currency;
}

/** `£50.00`, but `50.00 DKK`: a code standing in for a symbol follows the figure. */
const withSymbol = (figure: string, currency: string): string => {
  const symbol = getCurrencySymbol(currency);
  return symbol === currency ? `${figure} ${symbol}` : `${symbol}${figure}`;
};

/**
 * Whether to print a minus sign — false for anything that has ROUNDED to zero.
 *
 * Zero has no sign to show. Decimal keeps one anyway: a JS negative zero (which
 * float arithmetic produces from `2000 - 2000` in the wrong order, and which a
 * float running balance produces all the time) and any small negative that
 * rounds away both answer true to isNegative() while printing as 0.00. The
 * account register showed "-£0.00" against a day that netted out, which reads
 * like a rounding error in the user's own money.
 */
const showsMinus = (decimal: DecimalInstance): boolean =>
  decimal.isNegative() && !decimal.isZero();

/**
 * ─ NEGATIVES WEAR PARENTHESES, NOT A MINUS ─────────────────────────────────
 *
 * `(£417.54)`, never `-£417.54`. Claude Design's ruling of 15 August, and it
 * strengthens P2 rather than adding anything: colour is a signal, but P2 never
 * said colour may be the ONLY signal — and for sign it was. A reader in
 * greyscale, in print, with a colour vision deficiency, or on a badly
 * calibrated monitor had one carrier for the difference between owing and
 * owning: a glyph four pixels wide, right-aligned, first to be clipped.
 *
 * Parentheses are the accounting convention for exactly this reason. They
 * predate colour displays and they read at any size. Same argument that put
 * dash patterns on the net-worth series rather than a third hue:
 *
 *     Colour may reinforce a distinction but may never be its only carrier.
 *
 * The symbol sits INSIDE the brackets, per convention: `(£417.54)`.
 * Colour is unchanged — the instrumented expense red still applies, and the
 * parentheses are an ADDITIONAL carrier rather than a replacement.
 *
 * Zero never wears them: `showsMinus` already refuses a negative zero, so a
 * day that nets out reads `£0.00` and not `(£0.00)`.
 *
 * NOT used by the exports. `csvExport` formats its own figures through
 * `formatDecimal`, which keeps the minus — parentheses are a display
 * convention and would break anything that parses the file. The PDF DOES come
 * through here, and should: it is a rendered document a person reads, which is
 * where the convention comes from.
 */
/**
 * `wholePounds` is a DISPLAY choice, per page (see WholePoundsContext): the
 * figure rounds half-up to the pound and drops its pennies. The sign rule
 * rides on the ROUNDED value, so a −£0.40 that rounds to zero wears no
 * brackets — the same guard formatCurrencyWhole below has always kept.
 */
export interface FormatCurrencyOptions {
  wholePounds?: boolean;
}

export function formatCurrency(
  amount: DecimalInstance | number,
  currency: string = 'GBP',
  options: FormatCurrencyOptions = {}
): string {
  const places = options.wholePounds ? 0 : 2;
  const decimal = toDecimal(amount).toDecimalPlaces(places, Decimal.ROUND_HALF_UP);
  const isNegative = showsMinus(decimal);
  const formatted = formatDecimal(decimal.abs(), places, { group: true });
  const body = withSymbol(formatted, currency);

  return isNegative ? `(${body})` : body;
}

/**
 * A PER-UNIT price, up to four decimal places — the registers' Price column.
 *
 * Money showed four-decimal unit prices, and penny shares need them: a
 * £0.0299 share rounded to £0.03 misstates the figure by a third of a penny
 * per unit, which across 199,702 units is real money (owner, 27 Aug: "best
 * be accurate with 4dp"). Two places minimum keep the familiar money shape;
 * beyond that, only places that carry information — £2.722, never £2.7200.
 *
 * AMOUNTS stay on {@link formatCurrency}: a price is a rate, not a money
 * amount (the same distinction numeric(20,8) draws in the schema), and this
 * formatter is for rates alone.
 */
export function formatUnitPrice(
  amount: DecimalInstance | number,
  currency: string = 'GBP'
): string {
  const decimal = toDecimal(amount).toDecimalPlaces(4, Decimal.ROUND_HALF_UP);
  const places = Math.max(2, decimal.decimalPlaces());
  const formatted = formatDecimal(decimal.abs(), places, { group: true });
  const body = withSymbol(formatted, currency);

  return showsMinus(decimal) ? `(${body})` : body;
}

/**
 * The same amount, said out loud.
 *
 * Screen readers at default punctuation verbosity DO NOT announce brackets, so
 * `(£417.54)` and `£417.54` sound identical — which would take the sign away
 * from exactly the readers the change is meant to help. The visible text may
 * change; the accessible name may not degrade.
 *
 * Pair them with `<Amount>`, or with an `aria-label` at the call site.
 */
export function formatCurrencyForSpeech(
  amount: DecimalInstance | number,
  currency: string = 'GBP'
): string {
  const decimal = toDecimal(amount).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
  const formatted = formatDecimal(decimal.abs(), 2, { group: true });
  const body = withSymbol(formatted, currency);

  return showsMinus(decimal) ? `minus ${body}` : body;
}

/**
 * Compact axis/summary notation: £8m, £2.4m, £750k, £2,000k — millions in m
 * (1dp only when not whole), thousands in k with grouping, whole units below
 * (owner, 21 Aug: '£2000k … doesn't look right'). The k tier keeps 1dp when
 * whole-thousand rounding would print two neighbouring ticks identically.
 * Negatives keep the minus: axis ticks are colourless compact notation, the
 * one place the brackets rule deliberately does not reach.
 */
export function formatCurrencyCompact(
  amount: DecimalInstance | number,
  currency: string = 'GBP'
): string {
  const decimal = toDecimal(amount);
  const abs = decimal.abs();
  const sign = decimal.isNegative() ? '-' : '';
  if (abs.greaterThanOrEqualTo(1_000_000)) {
    const millions = abs.dividedBy(1_000_000);
    return `${sign}${withSymbol(`${formatDecimal(millions, millions.isInteger() ? 0 : 1)}m`, currency)}`;
  }
  if (abs.greaterThanOrEqualTo(1_000)) {
    const thousands = abs.dividedBy(1_000);
    return `${sign}${withSymbol(`${formatDecimal(thousands, thousands.isInteger() ? 0 : 1, { group: true })}k`, currency)}`;
  }
  return `${sign}${withSymbol(formatDecimal(abs, 0, { group: true }), currency)}`;
}

// Format currency without fractional digits (floored values) for dashboard summaries
export function formatCurrencyWhole(
  amount: DecimalInstance | number | string,
  currency: string = 'GBP'
): string {
  const decimal = toDecimal(amount);
  const rounded = decimal.toDecimalPlaces(0, Decimal.ROUND_DOWN);
  // ROUND_DOWN takes -0.40 to zero, so this needs the same guard: a summary
  // card reading "-£0" is the same lie in fewer digits.
  const isNegative = showsMinus(rounded);
  const grouped = formatDecimal(rounded.abs(), 0, { group: true });

  // Same convention as `formatCurrency` above, for the same reason.
  const body = withSymbol(grouped, currency);
  return isNegative ? `(${body})` : body;
}

/**
 * Today's rates, from the first of these there is.
 *
 * exchangerate-api gives BREADTH (~160 currencies); the ECB reference rates
 * give the one authoritative figure per day for the majors, and they are the
 * provider every backdated figure already converts at. So the ECB's latest
 * OVERLAYS the api record wherever the ECB publishes: for any given currency,
 * "today" and "each day" can never quote two different providers (Design,
 * 24 Aug §1 — the chart's last point and the closing snapshot were £106 apart
 * on the same day). Both origins are in both content security policies;
 * connectSrcCoversFetchOrigins.test.ts guards it.
 */
async function readTodaysRates(): Promise<{ rates: ExchangeRates; provenance: RatesProvenance }> {
  const now = new Date();
  const source = rateSource();
  const linked = await source.isLinked();
  if (linked) {
    const broad = await source.latest().catch((error: unknown) => {
      currencyLogger.error('Error fetching exchange rates:', error);
      return null;
    });
    const reference = await source.latestReference().catch((error: unknown) => {
      currencyLogger.error('Error fetching ECB reference rates:', error);
      return null;
    });
    if (reference !== null) {
      // With the api down, the ECB majors overlay the stored approximations —
      // live for the currencies the ECB covers, which is near-certainly every
      // currency a ledger here holds.
      return {
        rates: { ...(broad ?? FALLBACK_RATES), ...reference, GBP: 1 },
        provenance: { source: 'ecb', asOf: now },
      };
    }
    if (broad !== null) return { rates: broad, provenance: { source: 'api', asOf: now } };
  }

  // Nothing fetched, so what is already here, over the approximations. The
  // caller is TOLD which: a total built on a guess must be able to say so.
  const kept = await keptRates(now);
  const rates: ExchangeRates = { ...FALLBACK_RATES };
  for (const [currency, { rate }] of kept) rates[currency] = rate;
  return {
    rates: { ...rates, GBP: 1 },
    provenance: {
      source: kept.size > 0 ? 'kept' : 'fallback',
      asOf: now,
      keptDays: new Map([...kept].map(([currency, { day }]) => [currency, day])),
      ...(linked ? {} : { linkOff: true }),
    },
  };
}

// Get cached or fresh exchange rates
export async function getExchangeRates(): Promise<ExchangeRates> {
  return (await getExchangeRatesWithProvenance()).rates;
}

/**
 * The rates, and where they came from.
 *
 * The same fetch and the same cache as {@link getExchangeRates} — that function
 * is now this one with the provenance dropped, so there is exactly one cache and
 * no way for the two to disagree about which rates are in hand.
 */
export async function getExchangeRatesWithProvenance(): Promise<{
  rates: ExchangeRates;
  provenance: RatesProvenance;
}> {
  const now = Date.now();
  const version = ratesVersion();

  // A LIVE quote (ecb or api) holds for the hour; anything else asks again
  // sooner. See FALLBACK_CACHE_DURATION.
  if (ratesCache && ratesCache.version === version) {
    const { source } = ratesCache.provenance;
    const ttl = source === 'ecb' || source === 'api' ? CACHE_DURATION : FALLBACK_CACHE_DURATION;
    if (now - ratesCache.timestamp < ttl) return { rates: ratesCache.rates, provenance: ratesCache.provenance };
  }

  const fresh = await readTodaysRates();
  ratesCache = { ...fresh, timestamp: now, version };
  return fresh;
}

/**
 * Where the rates currently in hand came from, WITHOUT fetching.
 *
 * `null` means nothing has been fetched yet in this session, which is the
 * honest answer for a surface that has not converted anything: it has no
 * provenance to show because it has used no rates.
 */
export function getRatesProvenance(): RatesProvenance | null {
  return ratesCache?.provenance ?? null;
}

// Convert amount from one currency to another using Decimal
export async function convertCurrency(
  amount: DecimalInstance | number,
  fromCurrency: string,
  toCurrency: string
): Promise<DecimalInstance> {
  const decimalAmount = toDecimal(amount);
  
  if (fromCurrency === toCurrency) {
    return decimalAmount;
  }
  
  try {
    const rates = await getExchangeRates();
    
    // Check if we have rates for both currencies
    if (!rates[fromCurrency] || !rates[toCurrency]) {
      currencyLogger.warn(`Missing exchange rate for ${fromCurrency} or ${toCurrency}`);
      return decimalAmount; // Return original amount if conversion fails
    }
    
    // Convert to GBP first (base currency), then to target currency
    const fromRate = new Decimal(rates[fromCurrency]);
    const toRate = new Decimal(rates[toCurrency]);
    
    let inGBP: DecimalInstance;
    if (fromCurrency === 'GBP') {
      inGBP = decimalAmount;
    } else {
      inGBP = decimalAmount.dividedBy(fromRate);
    }
    
    let converted: DecimalInstance;
    if (toCurrency === 'GBP') {
      converted = inGBP;
    } else {
      converted = inGBP.times(toRate);
    }
    
    return converted;
  } catch (error) {
    currencyLogger.error('Currency conversion error:', error);
    return decimalAmount; // Return original amount if conversion fails
  }
}

/**
 * A total summed across currencies, and everything a reader needs to judge it.
 *
 * The point of the extra fields: a single number cannot say whether it was
 * converted at live rates, converted at approximations, or partly not converted
 * at all — and those three deserve different amounts of trust.
 */
export interface ConvertedTotal {
  total: DecimalInstance;
  /**
   * Where the rates came from, or `null` when NO conversion was needed because
   * every amount was already in the target currency.
   *
   * The null is load-bearing. A person with one currency has no rates involved
   * in their totals, so there is nothing to disclose to them and the surfaces
   * that read this render nothing at all.
   */
  provenance: RatesProvenance | null;
  /**
   * Currencies whose rate was missing. Their amounts were added UNCONVERTED,
   * which is the pre-existing behaviour — reported now instead of only being
   * written to the console, because it makes the total wrong by however much
   * those rows were worth.
   */
  unconverted: string[];
}

// Convert multiple amounts with different currencies to a single currency
export async function convertMultipleCurrencies(
  amounts: Array<{ amount: DecimalInstance | number; currency: string }>,
  toCurrency: string
): Promise<DecimalInstance> {
  return (await convertMultipleCurrenciesWithProvenance(amounts, toCurrency)).total;
}

/**
 * {@link convertMultipleCurrencies}, with the provenance kept rather than
 * discarded. That function is now this one with the answer narrowed, so the two
 * cannot compute a total differently.
 */
export async function convertMultipleCurrenciesWithProvenance(
  amounts: Array<{ amount: DecimalInstance | number; currency: string }>,
  toCurrency: string
): Promise<ConvertedTotal> {
  // Nothing to convert: every amount is already in the target currency. No
  // rates are fetched and no provenance is reported, because none was used.
  if (amounts.every(({ currency }) => currency === toCurrency)) {
    return {
      total: amounts.reduce((sum, { amount }) => sum.plus(toDecimal(amount)), new Decimal(0)),
      provenance: null,
      unconverted: [],
    };
  }

  try {
    const { rates, provenance } = await getExchangeRatesWithProvenance();

    let total = new Decimal(0);
    const unconverted = new Set<string>();

    for (const { amount, currency } of amounts) {
      const decimalAmount = toDecimal(amount);

      if (currency === toCurrency) {
        total = total.plus(decimalAmount);
        continue;
      }

      // Check if we have rates for the currency
      if (!rates[currency] || !rates[toCurrency]) {
        currencyLogger.warn(`Missing exchange rate for ${currency} or ${toCurrency}`);
        unconverted.add(currency);
        total = total.plus(decimalAmount); // Add unconverted amount
        continue;
      }

      // Convert to GBP first, then to target currency
      const fromRate = new Decimal(rates[currency]);
      const toRate = new Decimal(rates[toCurrency]);

      let inGBP: DecimalInstance;
      if (currency === 'GBP') {
        inGBP = decimalAmount;
      } else {
        inGBP = decimalAmount.dividedBy(fromRate);
      }

      let converted: DecimalInstance;
      if (toCurrency === 'GBP') {
        converted = inGBP;
      } else {
        converted = inGBP.times(toRate);
      }

      total = total.plus(converted);
    }

    return {
      total,
      provenance: provenanceFor(provenance, [toCurrency, ...amounts.map(({ currency }) => currency)]),
      unconverted: [...unconverted],
    };
  } catch (error) {
    currencyLogger.error('Currency conversion error:', error);
    // Fallback: just sum amounts without conversion. Every foreign currency in
    // the set is reported as unconverted, because that is exactly what happened
    // — the total is a sum of figures in currencies that were never reconciled.
    return {
      total: amounts.reduce((sum, { amount }) => sum.plus(toDecimal(amount)), new Decimal(0)),
      provenance: getRatesProvenance(),
      unconverted: [...new Set(amounts.map(a => a.currency).filter(c => c !== toCurrency))],
    };
  }
}
