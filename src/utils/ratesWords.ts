/**
 * The sentences that say which exchange rates a figure was built on. `kept` is
 * a desktop window with the link off: its rates were entered by hand, or
 * fetched before it was switched off, and are not a published daily series.
 */
export const datedRatesBasis = (kept: boolean): string =>
  kept
    ? '≈ Converted at the exchange rates kept here. Each is used from its own day until the next one, and the first is used for the days before it.'
    : '≈ Converted at each day’s ECB reference rate. Weekends and holidays carry the previous business day’s rate.';

/** Fits after "at": "money in and out at each day’s ECB reference rate". */
export const dayRateName = (kept: boolean): string =>
  kept ? 'the rate kept here for each day' : 'each day’s ECB reference rate';

/** "USD", "USD and EUR", "CAD, EUR and USD". */
export const currencyNames = (codes: readonly string[]): string =>
  codes.length < 2 ? codes.join('') : `${codes.slice(0, -1).join(', ')} and ${codes[codes.length - 1]}`;

/** Which currencies a total leaves out, and what to do about it. */
export function leftOutOfTotals(currencies: readonly string[], linkOff: boolean): string {
  return `Amounts in ${currencyNames(currencies)} are not counted in these totals, because there is no exchange rate for ${
    currencies.length === 1 ? 'it' : 'them'
  }.${linkOff ? ' You can enter one, or switch on published rates, in App Settings.' : ''}`;
}
