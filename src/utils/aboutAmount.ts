/**
 * An "about" figure, worded as part of the amount (owner, 2 Dec 2026).
 *
 * A varying payment is forecast at a median and said to be "about" it. The
 * app writes money out in brackets, (£2,456.08), and "about (£2,456.08)" put
 * the word outside the figure it qualifies. So the word goes inside the
 * brackets, (about £2,456.08), and in front of anything else, about £20.00 or
 * about +£2,000.00. Takes the figure already formatted, so the bracket and
 * sign conventions stay the formatter's.
 */
export function aboutAmount(formatted: string): string {
  return formatted.startsWith('(') ? `(about ${formatted.slice(1)}` : `about ${formatted}`;
}
