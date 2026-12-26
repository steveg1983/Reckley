/**
 * WHICH HOLDINGS HAVE A LIVE PRICE, AND WHEN THAT PRICE IS OUT OF DATE.
 *
 * Two questions the Portfolio tab asks of every row (owner, 26 Dec 2026).
 *
 * ── A LIVE PRICE NEEDS A TICKER ────────────────────────────────────────────
 * A structured product or a fund entered by hand is listed under its name,
 * and no price service knows a name. Update quotes used to ask for it anyway
 * and report the same red failure on every press. The symbol itself says
 * which kind it is: the price endpoint refuses anything that is not shaped
 * like a ticker, so the one pattern lives here and both sides read it. A
 * hand-typed name that happens to be shaped like a ticker is still asked for.
 *
 * ── A PRICE IS OUT OF DATE AFTER A WEEK ────────────────────────────────────
 * Prices are fetched every weekday night. The longest ordinary closures here
 * (Christmas, Easter) leave a price five days old at most, so a week means
 * the service has been refusing it. Only live prices are judged: a price a
 * person sets is as old as their last statement, and a warning that never
 * goes away teaches people to ignore the ones that matter.
 *
 * Runs on the server too (api/_lib/quotes), so its imports carry `.js`.
 */
import { dayOf } from '../../utils/dayKey.js';

/** Letters, digits and a few separators: BRK-B, SHEL.L, BTC-USD, 0P0000KSPA.L. */
const TICKER = /^[A-Z0-9][A-Z0-9.\-^=]{0,19}$/;

/** Whether a price service can be asked about this symbol at all. */
export const hasLivePrice = (symbol: string): boolean => TICKER.test(symbol.trim().toUpperCase());

/** The oldest a live price may be, in days, before the page says so. */
export const LIVE_PRICE_GOOD_FOR_DAYS = 7;

const MS_PER_DAY = 86_400_000;

/** Whole calendar days between the price's day and today, both where the person is. */
export const priceAgeInDays = (pricedAt: Date, now: Date = new Date()): number =>
  Math.round((Date.parse(dayOf(now)) - Date.parse(dayOf(pricedAt))) / MS_PER_DAY);

/** How old a holding's live price is, when that is too old; null when there is nothing to warn about. */
export function outOfDateDays(
  holding: { symbol: string; lastUpdated: Date | null; hasPrice: boolean },
  now: Date = new Date()
): number | null {
  if (!holding.hasPrice || holding.lastUpdated === null || !hasLivePrice(holding.symbol)) return null;
  const age = priceAgeInDays(holding.lastUpdated, now);
  return age > LIVE_PRICE_GOOD_FOR_DAYS ? age : null;
}
