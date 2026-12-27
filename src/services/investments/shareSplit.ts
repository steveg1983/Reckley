/**
 * A share split's sums that are not the fold's.
 *
 * The folds (securityRegister, investmentValuation, refoldPosition) multiply
 * the units and scale the last known price themselves, so a position reads
 * right from its events alone. Two things sit outside them:
 *
 *  - what the person typed: "2 new for every 1 held", which must be two
 *    plain numbers above zero and not the same number;
 *  - the holding row's PRICE SNAPSHOT, which the Portfolio tab multiplies by
 *    the units held. After a split it is still a price per old unit, so a
 *    two-for-one would read twice its worth until the next quote, and for a
 *    security priced by hand, until somebody revalued it.
 */

import { toDecimal, type DecimalInstance } from '../../utils/decimal';
import { unitsAfterSplit } from './events';
import { refoldPosition, type EventForRefold } from './refoldPosition';

export interface SplitRatio {
  /** New units… */
  to: DecimalInstance;
  /** …for every this many held. */
  from: DecimalInstance;
}

const plainPositive = (raw: string): DecimalInstance | null => {
  const text = raw.trim();
  if (text === '' || Number.isNaN(Number(text)) || Number(text) <= 0) return null;
  return toDecimal(text);
};

/** The typed ratio, or the sentence saying why it is not one. */
export function readSplitRatio(
  toText: string,
  fromText: string
): { ratio: SplitRatio; error: null } | { ratio: null; error: string } {
  const to = plainPositive(toText);
  const from = plainPositive(fromText);
  if (to === null || from === null) {
    return { ratio: null, error: 'Both sides of the split must be plain numbers above zero.' };
  }
  if (to.equals(from)) {
    return { ratio: null, error: 'That is the same number on both sides, which changes nothing.' };
  }
  return { ratio: { to, from }, error: null };
}

/**
 * The price to record on the day of the split so the snapshot is a price per
 * NEW unit: the last price known on or before that day, scaled. Null when
 * there is nothing to scale, or when a price dated AFTER the split exists:
 * that one is already a price per new unit, and the snapshot follows it.
 */
export function priceAfterSplit(
  series: readonly { date: string; price: string }[],
  splitDay: string,
  ratio: SplitRatio
): string | null {
  let last: { date: string; price: string } | null = null;
  for (const point of series) {
    if (point.date > splitDay) return null;
    if (last === null || point.date >= last.date) last = point;
  }
  if (last === null) return null;
  return toDecimal(last.price).times(ratio.from).dividedBy(ratio.to).toDecimalPlaces(8).toString();
}

/**
 * The other way: a split deleted because it never happened. The price on its
 * day is a price per NEW unit (written by {@link priceAfterSplit}, or typed
 * since), and the units are about to be the old ones again, so it is scaled
 * back. `'later'` when a price dated after the split exists: that is a real
 * quote this module cannot restate, and the caller says to revalue. Null
 * when the day of the split has no price, so there is nothing to put back.
 */
export function priceAfterSplitRemoved(
  series: readonly { date: string; price: string }[],
  splitDay: string,
  ratio: SplitRatio
): string | 'later' | null {
  let onTheDay: string | null = null;
  for (const point of series) {
    if (point.date > splitDay) return 'later';
    if (point.date === splitDay) onTheDay = point.price;
  }
  if (onTheDay === null) return null;
  return toDecimal(onTheDay).times(ratio.to).dividedBy(ratio.from).toDecimalPlaces(8).toString();
}

export interface SplitOutcome {
  before: DecimalInstance;
  after: DecimalInstance;
  /**
   * What is left over from whole shares; zero when there is nothing over, and
   * when the holding was already in fractions, which it simply goes on being
   * (a fund, or a broker that deals in part shares).
   */
  partShare: DecimalInstance;
}

/**
 * What a split does to the units held ON ITS DAY, which is not what is held
 * now when it is recorded late. A company rarely issues part of a share: the
 * piece left over is usually paid out in cash, and that is a sale of it.
 * Null when nothing was held on the day.
 */
export function splitOutcome(
  events: readonly (EventForRefold & { date: string })[],
  /** What is held, for a holding with no recorded trades. */
  heldNow: DecimalInstance,
  splitDay: string,
  ratio: SplitRatio
): SplitOutcome | null {
  const before = events.length === 0
    ? heldNow
    : refoldPosition(events.filter((event) => event.date <= splitDay))?.quantity;
  if (before === undefined || before.isZero()) return null;
  const after = unitsAfterSplit(before, ratio.to.dividedBy(ratio.from));
  const partShare = before.isInteger() ? after.minus(after.floor()) : toDecimal('0');
  return { before, after, partShare };
}
