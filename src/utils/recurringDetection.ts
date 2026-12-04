// Runs in Vercel's node runtime as well as the browser (api/_lib/forecast-push.ts):
// every relative import here must carry .js, and none may reach the browser's
// services (see src/test/serverlessImportClosure.test.ts).
import { toDecimal, type DecimalInstance } from './decimal.js';

/**
 * Recurring-payment detection — the app noticing a pattern in the ledger.
 *
 * DESIGN (Claude Design handover, 17 Aug 2026): a detection is an INFERENCE,
 * not a fact, and must carry its evidence — the payment count, the span, the
 * most recent date and the next expected one are the confidence, stated in
 * terms the reader can check. No confidence percentages, ever: "87% sure" is
 * a number the app cannot justify to a reader. Irregular patterns say so in
 * words rather than being rounded to "monthly".
 *
 * ── HOW A PATTERN QUALIFIES ────────────────────────────────────────────────
 * The discriminator between a subscription and a habit is the AMOUNT. Netflix
 * is the same figure to the penny month after month; a supermarket is a
 * different figure every visit. So rows are grouped by payee-and-account,
 * and within a group only RUNS of consecutive identical amounts count —
 * two or more payments at exactly the same figure. A one-off odd amount at a
 * regular payee (a top-up, a partial refund) drops out without breaking the
 * pattern around it; a payee whose every amount differs produces no runs and
 * no detection. Three qualifying payments is the floor — two of anything is
 * a coincidence.
 *
 * A change of run — one sustained figure giving way to another — is a PRICE
 * CHANGE, the single most useful thing this detection can surface, and is
 * reported with its date and annual impact.
 *
 * ── A PAYEE THE USER HAS VOUCHED FOR IS READ LENIENTLY ─────────────────────
 * The amount rule tells a subscription from a shop, but it also silences a
 * commitment whose figure genuinely moves — a tradesman's retainer, a
 * variable utility. When the user has CONFIRMED a pattern (the report's
 * Confirm, or Mark as recurring on a transaction), that judgment outranks the
 * heuristic: every payment at the payee counts, two payments are enough to
 * show a rhythm, and the cadence is still classified honestly — a vouched
 * pattern that wanders says "roughly every 5 weeks" like any other. What
 * vouching never does is invent payments or a rhythm; one payment is still
 * one payment, and shows nothing.
 *
 * ── A RENAMED PAYEE IS STILL ONE COMMITMENT ────────────────────────────────
 * Banks re-label. The owner's own case (18 Aug): a maintenance payment that
 * ran for years under one wording, then reappeared under a longer one — same
 * account, same figure, same category, same day-of-month — and the detector
 * reported a stopped pattern plus a young one. So groups are STITCHED when
 * the evidence is overwhelming, all five conditions at once:
 *
 *   1. one label's words are contained in the other's (a rename extends or
 *      truncates; "ACME" ⊂ "ACME PROPERTY MAINTENANCE" stitches, while two
 *      unrelated payees that merely share a figure never do);
 *   2. the figure at the joint matches to the penny;
 *   3. the category at the joint matches, and both rows have one;
 *   4. both sides are sustained — two or more payments each;
 *   5. the combined dates still hold ONE rhythm (which also rules out a gap
 *      at the joint: a rhythm with a hole in it is not regular).
 *
 * The newest label is the identity; the older ones are carried as
 * `formerLabels` so the evidence line can say "previously labelled …", and
 * `payeeKeys` carries every identity so a verdict stored before the rename
 * still finds its pattern. A replacement that shares no wording (one
 * supplier swapped for another at the same price) deliberately does NOT
 * stitch — that is a question for the user, not an inference.
 *
 * ── ONE PAYEE, SEVERAL COMMITMENTS (owner, 4 Dec 2026) ─────────────────────
 * The owner's own case: one streaming service taking three payments a month
 * from one card, on three days at three prices, all under one name. Grouped
 * by payee alone they are one muddle: no run of identical amounts, a rhythm
 * of about ten days, and a forecast of the latest figure on dates that are
 * nobody's. "It should show 3 lines if each have been regularly coming out
 * of the account."
 *
 * So a payee's rows are read by AMOUNT first. Each amount with three or more
 * payments holding a weekly, monthly or annual rhythm is a stream (older rows
 * that break the rhythm are left out of it). When two or more streams RUN AT
 * THE SAME TIME, the payee is split into LANES, one pattern each, and every
 * rule below then reads a lane as it reads any payee:
 *
 *   - a stream that begins after another ended, on the same rhythm, is that
 *     lane's PRICE CHANGE, not a new lane. Streams that never overlap are one
 *     commitment whose price moved, and the payee is not split at all;
 *   - a later row at an amount of its own joins the lane whose rhythm it
 *     continues (the first payment at a new price is still the payment);
 *   - a later row the bank has relabelled ("ACME" become "ACME LONDON") is
 *     taken into the lane when one label's words contain the other's, the
 *     figure is the lane's to the penny, the category matches and the rhythm
 *     holds: the stitch's evidence, asked of one row.
 *
 * A lane's key is the payee's key plus `::@` and its oldest figure, and
 * `amountKeys` lists the figures its rows have had, so a reader matching real
 * rows to a pattern does not take a sibling lane's. A verdict is still stored
 * per PAYEE: confirming one lane confirms the payee, so its lanes together.
 *
 * ── TRANSFERS ARE A KIND OF THEIR OWN (owner, 2 Dec 2026) ──────────────────
 * A standing order to an ISA and a monthly card payment are regular money,
 * and a forecast that leaves them out is wrong. They are detected by the same
 * rules (account, direction, payee wording, rhythm, the same thresholds), but
 * grouped APART from payments and marked `kind: 'transfer'`, so nothing that
 * sums commitments or spending can count moving your own money as either.
 *
 * One difference, and why: a card payment is a different figure every month,
 * so the identical-amounts rule would never see it, though a monthly payment
 * from your current account to your card is not a habit that happens to
 * repeat. Between your own accounts the RHYTHM is the evidence: a transfer
 * group whose amounts never form a run still qualifies when every payment
 * counts and the dates hold a weekly, monthly or annual rhythm. It is marked
 * `amountsVary`, and forecast "about" a median. An irregular one does not
 * qualify unless the user vouches for it, exactly as a payment would not.
 *
 * The two legs of a linked transfer are one standing order. Each leg is its
 * own pattern in its own account (each register and each forecast moves by
 * its own leg), and `counterpart` names the pattern on the other side: the
 * group holding most of this group's linked rows (`linkedTransferId`). A
 * verdict given to either leg is read as a verdict on both, so the user never
 * confirms one standing order twice. A transfer with no linked other side
 * (one leg imported, the other account not in the app) stands on its own.
 *
 * ── WHAT THIS NEVER DOES ───────────────────────────────────────────────────
 * Reads the register; never writes it. A detection is not a transaction and
 * must never be edited into one (handover §5). Confirm/dismiss state lives
 * beside the detections — not on the rows they were read from.
 */

export type RecurringCadence = 'weekly' | 'monthly' | 'annual' | 'irregular';

/** A payment to or from someone else, or money moved between your own accounts. */
export type RecurringKind = 'payment' | 'transfer';

/** The pattern on the other side of a linked transfer: the other leg. */
export interface RecurringCounterpart {
  key: string;
  accountId: string;
  direction: 'in' | 'out';
  /** Every identity the other leg has worn, for matching its verdicts. */
  payeeKeys: string[];
}

export interface RecurringPriceChange {
  /** Magnitudes, in the account's currency. */
  from: DecimalInstance;
  to: DecimalInstance;
  /** First payment at the new figure. */
  when: Date;
  /** Signed: positive when the commitment grew. Annualised at the cadence. */
  annualDelta: DecimalInstance;
}

export interface RecurringDetection {
  /** Stable identity for confirm/dismiss state: account + normalised payee + direction. */
  key: string;
  /** The most recent raw description — what the reader will recognise. */
  description: string;
  /**
   * The normalised payee identity the pattern was grouped by. Exposed so an
   * answer can be STORED against the pattern (utils/suggestionDismissals'
   * recurringAnswerKey) without re-deriving the normalisation at a call site
   * that could drift from this module's.
   */
  payeeKey: string;
  /**
   * EVERY identity this pattern has worn, newest first — `payeeKey` plus the
   * normalised keys of any stitched-away labels. A verdict is MATCHED against
   * all of them (a Confirm given before the bank renamed the payee must keep
   * feeding the calendar) and STORED against the first.
   */
  payeeKeys: string[];
  /**
   * The most recent raw description of each stitched-away label, oldest
   * first — what "previously labelled …" shows. Empty when nothing was
   * stitched.
   */
  formerLabels: string[];
  accountId: string;
  /** 'out' is a commitment; 'in' is recurring income (a salary), kept for the calendar. */
  direction: 'in' | 'out';
  cadence: RecurringCadence;
  /** "monthly", or in words when irregular: "roughly every 5 weeks". */
  cadenceLabel: string;
  /** The CURRENT figure — the latest sustained run's amount, as a magnitude. */
  amount: DecimalInstance;
  /** What a year of this costs (or brings), at the cadence. */
  annualEquivalent: DecimalInstance;
  /** The evidence: how many qualifying payments, over what span. */
  count: number;
  firstDate: Date;
  lastDate: Date;
  /**
   * The last payment stepped once along the rhythm (stepRecurringDate), as a
   * local calendar day. null when the pattern has stopped.
   */
  nextExpected: Date | null;
  /** Ran, then didn't: more than two rhythms of silence. */
  stopped: boolean;
  priceChange: RecurringPriceChange | null;
  medianIntervalDays: number;
  /**
   * True when the identical-amounts rule was WAIVED because the user vouched
   * for the payee: every payment counted, and the figure shown is simply the
   * latest. The evidence line says so — a claim resting on the user's own
   * judgment must not dress as one resting on the arithmetic.
   */
  relaxed: boolean;
  /** A payment (income or spending), or a transfer between your own accounts. */
  kind: RecurringKind;
  /**
   * True when the figure is not one repeated amount: a vouched pattern read
   * leniently (`relaxed`), or a transfer admitted by its rhythm. A forecast
   * reads such a pattern "about" a median rather than at a price.
   */
  amountsVary: boolean;
  /** The other leg of a linked transfer, or null. Always null for a payment. */
  counterpart: RecurringCounterpart | null;
  /**
   * For one of several commitments at one payee (a lane), every figure its
   * rows have had, to the penny as "9.00": a real row of the payee at another
   * figure is a sibling lane's, not this one's. null for a payee that is one
   * pattern, where every row under its labels is its own.
   */
  amountKeys: string[] | null;
}

interface TransactionLike {
  accountId: string;
  description: string;
  amount: number;
  date: Date | string;
  type: string;
  /** The category id, when filed — one of the stitch's corroborators. */
  category?: string;
  /** The row's own id, so a linked transfer's other leg can be found. */
  id?: string;
  /** The other leg's row id, on a linked transfer. */
  linkedTransferId?: string | null;
}

export interface RecurringDetectionOptions {
  /**
   * Has the user vouched for this payee? Wired to the stored
   * 'recurring-confirmed' verdicts by every caller (the report, the
   * calendar), but taken as a predicate so this module never learns the
   * dismissal-key format.
   */
  isVouched?: (accountId: string, direction: 'in' | 'out', payeeKey: string) => boolean;
}

const DAY_MS = 86_400_000;

/** At least this many qualifying payments before a pattern is claimed. */
export const MIN_PAYMENTS = 3;

/** Payments enough to show a rhythm once the USER has said it is one. */
export const MIN_VOUCHED_PAYMENTS = 2;

/**
 * The direction a signed amount travels — one definition, used by the
 * detector and by every surface that writes a verdict about a transaction,
 * so a key built at a call site cannot disagree with the grouping here.
 */
export function recurringDirectionOf(amount: number): 'in' | 'out' {
  return amount < 0 ? 'out' : 'in';
}

/**
 * The payee identity behind a raw bank description: lowercased, with digits
 * and punctuation collapsed — "NETFLIX.COM 4029" and "NETFLIX.COM 5817" are
 * one payee wearing two reference numbers. A description that is ALL digits
 * keeps its raw form rather than collapsing to nothing.
 */
export function normalisePayeeKey(description: string): string {
  const collapsed = description
    .toLowerCase()
    .replace(/\d+/g, ' ')
    .replace(/[^a-z&' ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return collapsed === '' ? description.toLowerCase().trim() : collapsed;
}

/** Median of a non-empty numeric array. */
const median = (values: number[]): number => {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
};

/**
 * The cadence a rhythm belongs to, with the windows deliberately generous —
 * a monthly direct debit lands on the nearest working day, so its intervals
 * wander 28–33 days. Everything outside a window is IRREGULAR and says so in
 * words (handover §2: rounding "roughly every 5 weeks" to "monthly" is not
 * honest).
 */
function classifyCadence(medianDays: number, maxDeviation: number): {
  cadence: RecurringCadence;
  label: string;
  annualFactor: DecimalInstance;
} {
  // A rhythm is only a rhythm if the intervals hold to it: one interval
  // straying more than half the median from it means the words below would
  // claim a regularity the dates do not show.
  const regular = maxDeviation <= medianDays * 0.5;
  if (regular && medianDays >= 6 && medianDays <= 8) {
    return { cadence: 'weekly', label: 'weekly', annualFactor: toDecimal(52) };
  }
  // 26–33, not 26–35: a real direct debit wanders to 33 (a 31-day month plus
  // a weekend shift), but 35 is five weeks — the handover's own example of a
  // rhythm that must NOT be rounded to "monthly".
  if (regular && medianDays >= 26 && medianDays <= 33) {
    return { cadence: 'monthly', label: 'monthly', annualFactor: toDecimal(12) };
  }
  if (regular && medianDays >= 350 && medianDays <= 380) {
    return { cadence: 'annual', label: 'annual', annualFactor: toDecimal(1) };
  }
  // In words, at the truthful unit: days under a fortnight, weeks under a
  // quarter, months beyond. 365.25/median annualises what was observed.
  const label =
    medianDays < 14 ? `roughly every ${Math.round(medianDays)} days`
      : medianDays < 90 ? `roughly every ${Math.round(medianDays / 7)} weeks`
        : `roughly every ${Math.round(medianDays / 30.44)} months`;
  return {
    cadence: 'irregular',
    label,
    annualFactor: toDecimal(365.25).dividedBy(toDecimal(medianDays)),
  };
}

/**
 * THE ONE STEPPING RULE: the k-th occurrence after `anchor` on a pattern's
 * rhythm, as a local calendar day (owner, 2 Dec 2026: two screens disagreeing
 * about a date is what one rule exists to prevent).
 *
 * A monthly pattern steps by calendar months on the anchor's day of the month,
 * clamped to a short month's end, and an annual one by years. Stepping by the
 * median instead (30 or 31 days) put a direct debit on the 5th one month and
 * the 6th the next, and drifts five days over a year, which moves a salary past
 * the bills it pays in a forecast. Every other rhythm steps by its median in
 * whole calendar days, through local dates so a clock change cannot move it.
 *
 * `nextExpected` is this at k = 1, and utils/expectedItems walks it for every
 * k, so the report, the register, the Calendar and the Forecast tab all read
 * their dates from here.
 */
export function stepRecurringDate(
  anchor: Date,
  k: number,
  cadence: RecurringCadence,
  medianIntervalDays: number
): Date {
  const year = anchor.getFullYear();
  const month = anchor.getMonth();
  const day = anchor.getDate();
  if (cadence === 'monthly' || cadence === 'annual') {
    const first = new Date(year, month + (cadence === 'monthly' ? k : 12 * k), 1);
    const lastDay = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate();
    return new Date(first.getFullYear(), first.getMonth(), Math.min(day, lastDay));
  }
  return new Date(year, month, day + k * Math.round(medianIntervalDays));
}

interface QualifyingRow {
  date: Date;
  /** Magnitude, to the penny — the run identity. */
  amountKey: string;
  amount: DecimalInstance;
  description: string;
  /** The category id, or null when the row is unfiled. */
  category: string | null;
  id: string | null;
  linkedId: string | null;
}

interface Group {
  accountId: string;
  direction: 'in' | 'out';
  kind: RecurringKind;
  payeeKey: string;
  /** Sorted by date, oldest first, before the stitch pass runs. */
  rows: QualifyingRow[];
  /** See {@link RecurringDetection.formerLabels}. */
  formerLabels: string[];
  /** The normalised keys of every stitched-away label. */
  formerPayeeKeys: string[];
  /** Other labels a lane has taken relabelled rows from: matched, never shown as "previously". */
  alsoPayeeKeys: string[];
  /** One of several commitments at one payee, split apart by amount. */
  lane: boolean;
}

const tokensOf = (payeeKey: string): Set<string> =>
  new Set(payeeKey.split(' ').filter(Boolean));

/** True when the smaller set's every token appears in the larger's. */
const oneLabelContainsTheOther = (a: string, b: string): boolean => {
  const [tokensA, tokensB] = [tokensOf(a), tokensOf(b)];
  const [small, large] = tokensA.size <= tokensB.size ? [tokensA, tokensB] : [tokensB, tokensA];
  for (const token of small) if (!large.has(token)) return false;
  return true;
};

/**
 * Do these dates, in order, hold to ONE rhythm? The same regularity test the
 * cadence words use (no interval straying more than half the median), which
 * is what makes it the right joint test for a stitch: a gap where a rhythm
 * paused between two labels fails it, and so does a same-day duplicate.
 */
const rhythmHolds = (rows: readonly QualifyingRow[]): boolean => {
  const intervals: number[] = [];
  for (let i = 1; i < rows.length; i++) {
    intervals.push((rows[i].date.getTime() - rows[i - 1].date.getTime()) / DAY_MS);
  }
  if (intervals.length === 0 || intervals.some(days => days < 1)) return false;
  const medianDays = median(intervals);
  return intervals.every(days => Math.abs(days - medianDays) <= medianDays * 0.5);
};

const firstTime = (rows: readonly QualifyingRow[]): number => rows[0].date.getTime();
const lastTime = (rows: readonly QualifyingRow[]): number => rows[rows.length - 1].date.getTime();

/** Were both of these being paid over some of the same days? */
const ranTogether = (a: readonly QualifyingRow[], b: readonly QualifyingRow[]): boolean =>
  firstTime(a) <= lastTime(b) && firstTime(b) <= lastTime(a);

/** Do these dates hold a weekly, monthly or annual rhythm? */
const holdsNamedRhythm = (rows: readonly QualifyingRow[]): boolean => {
  const intervals: number[] = [];
  for (let i = 1; i < rows.length; i++) {
    intervals.push((rows[i].date.getTime() - rows[i - 1].date.getTime()) / DAY_MS);
  }
  if (intervals.length === 0 || intervals.some(days => days < 1)) return false;
  const medianDays = median(intervals);
  const maxDeviation = Math.max(...intervals.map(days => Math.abs(days - medianDays)));
  return classifyCadence(medianDays, maxDeviation).cadence !== 'irregular';
};

/** The longest run of the newest rows, three or more, that holds a named rhythm. */
const steadyTail = (rows: readonly QualifyingRow[]): QualifyingRow[] | null => {
  for (let start = 0; rows.length - start >= MIN_PAYMENTS; start++) {
    const tail = rows.slice(start);
    if (holdsNamedRhythm(tail)) return tail;
  }
  return null;
};

/** How far a row lands from the lane's next beat, in days. */
const distanceFromNextBeat = (lane: readonly QualifyingRow[], row: QualifyingRow): number => {
  const intervals: number[] = [];
  for (let i = 1; i < lane.length; i++) {
    intervals.push((lane[i].date.getTime() - lane[i - 1].date.getTime()) / DAY_MS);
  }
  return Math.abs((row.date.getTime() - lastTime(lane)) / DAY_MS - median(intervals));
};

/**
 * Split a payee that is several commitments at once into lanes (the header's
 * ONE PAYEE, SEVERAL COMMITMENTS). A payee with one steady figure, or whose
 * figures followed one another, is left exactly as it was.
 */
function splitConcurrentAmounts(groups: Map<string, Group>): void {
  for (const [key, group] of [...groups.entries()]) {
    const byAmount = new Map<string, QualifyingRow[]>();
    for (const row of group.rows) {
      const rows = byAmount.get(row.amountKey);
      if (rows) rows.push(row);
      else byAmount.set(row.amountKey, [row]);
    }
    const streams = [...byAmount.values()]
      .flatMap(rows => {
        const tail = steadyTail(rows);
        return tail ? [tail] : [];
      })
      .sort((a, b) => firstTime(a) - firstTime(b));
    if (streams.length < 2) continue;

    // A stream that begins after a lane ended, on its rhythm, is its price change.
    const lanes: QualifyingRow[][] = [];
    for (const stream of streams) {
      const continued = lanes.find(lane => lastTime(lane) < firstTime(stream) && rhythmHolds([...lane, ...stream]));
      if (continued) continued.push(...stream);
      else lanes.push([...stream]);
    }
    if (!lanes.some((lane, i) => lanes.some((other, j) => j > i && ranTogether(lane, other)))) continue;

    // A later row at a figure of its own joins the lane whose rhythm it continues.
    const laned = new Set(lanes.flat());
    for (const row of group.rows) {
      if (laned.has(row)) continue;
      const fits = lanes
        .filter(lane => lastTime(lane) < row.date.getTime() && rhythmHolds([...lane, row]))
        .sort((a, b) => distanceFromNextBeat(a, row) - distanceFromNextBeat(b, row));
      if (fits.length > 0) fits[0].push(row);
    }

    groups.delete(key);
    for (const lane of lanes) {
      groups.set(`${key}::@${lane[0].amountKey}`, {
        ...group,
        rows: lane,
        formerLabels: [...group.formerLabels],
        formerPayeeKeys: [...group.formerPayeeKeys],
        alsoPayeeKeys: [],
        lane: true,
      });
    }
  }
}

/**
 * A lane takes the later rows the bank has relabelled: the label's words
 * contain the lane's or are contained by them, the figure is the lane's to
 * the penny, the category matches, and the rhythm holds with the row added.
 * Only from a label that is not itself split into lanes; two lanes under two
 * labels are the stitch's to join.
 */
function adoptRelabelledRows(groups: Map<string, Group>): void {
  for (const lane of [...groups.values()]) {
    if (!lane.lane) continue;
    for (const [otherKey, other] of [...groups.entries()]) {
      if (other.lane || other.payeeKey === lane.payeeKey) continue;
      if (other.accountId !== lane.accountId || other.direction !== lane.direction || other.kind !== lane.kind) continue;
      if (!oneLabelContainsTheOther(other.payeeKey, lane.payeeKey)) continue;
      const left: QualifyingRow[] = [];
      for (const row of other.rows) {
        const last = lane.rows[lane.rows.length - 1];
        const isTheLanes = row.date.getTime() > last.date.getTime()
          && row.amountKey === last.amountKey
          && row.category !== null && row.category === last.category
          && rhythmHolds([...lane.rows, row]);
        if (isTheLanes) lane.rows.push(row);
        else left.push(row);
      }
      if (left.length === other.rows.length) continue;
      if (!lane.alsoPayeeKeys.includes(other.payeeKey)) lane.alsoPayeeKeys.push(other.payeeKey);
      other.rows = left;
      if (left.length === 0) groups.delete(otherKey);
    }
  }
}

/**
 * Merge groups that are one commitment under a renamed label — the five
 * conditions in the header, all required. The newest label absorbs the
 * older; a fixpoint loop lets a twice-renamed payee (A → B → C) stitch in
 * two passes, each joint proven on its own evidence.
 */
function stitchRenamedPayees(groups: Map<string, Group>): void {
  let merged = true;
  while (merged) {
    merged = false;
    const entries = [...groups.entries()];
    outer:
    for (const [, newer] of entries) {
      for (const [olderKey, older] of entries) {
        if (older === newer) continue;
        if (older.accountId !== newer.accountId || older.direction !== newer.direction) continue;
        if (older.kind !== newer.kind) continue;
        if (older.rows.length < 2 || newer.rows.length < 2) continue;
        const olderLast = older.rows[older.rows.length - 1];
        const newerFirst = newer.rows[0];
        // The older label must have finished before the newer began — a
        // period where both labels were paying is two payees, not a rename.
        if (olderLast.date.getTime() >= newerFirst.date.getTime()) continue;
        if (olderLast.amountKey !== newerFirst.amountKey) continue;
        if (!olderLast.category || olderLast.category !== newerFirst.category) continue;
        if (!oneLabelContainsTheOther(older.payeeKey, newer.payeeKey)) continue;
        const combined = [...older.rows, ...newer.rows];
        if (!rhythmHolds(combined)) continue;

        newer.rows = combined;
        newer.formerLabels.push(...older.formerLabels, olderLast.description);
        newer.formerPayeeKeys.push(...older.formerPayeeKeys, older.payeeKey);
        newer.alsoPayeeKeys.push(...older.alsoPayeeKeys.filter(k => !newer.alsoPayeeKeys.includes(k)));
        groups.delete(olderKey);
        merged = true;
        break outer;
      }
    }
  }
}

/**
 * The other leg of each transfer group: the group, in ANOTHER account, that
 * holds the most rows this group's rows are linked to. Ties go to the first
 * found, which is stable for a given ledger. A group with no linked rows has
 * no counterpart and stands on its own.
 */
function findTransferCounterparts(groups: ReadonlyMap<string, Group>): Map<string, RecurringCounterpart> {
  const groupOfRow = new Map<string, string>();
  for (const [key, group] of groups) {
    if (group.kind !== 'transfer') continue;
    for (const row of group.rows) if (row.id) groupOfRow.set(row.id, key);
  }
  const found = new Map<string, RecurringCounterpart>();
  for (const [key, group] of groups) {
    if (group.kind !== 'transfer') continue;
    const tally = new Map<string, number>();
    for (const row of group.rows) {
      const other = row.linkedId ? groupOfRow.get(row.linkedId) : undefined;
      if (other && other !== key) tally.set(other, (tally.get(other) ?? 0) + 1);
    }
    let best: string | null = null;
    for (const [other, count] of tally) {
      if (best === null || count > (tally.get(best) ?? 0)) best = other;
    }
    const other = best === null ? undefined : groups.get(best);
    if (best === null || !other || other.accountId === group.accountId) continue;
    found.set(key, {
      key: best,
      accountId: other.accountId,
      direction: other.direction,
      payeeKeys: [other.payeeKey, ...other.formerPayeeKeys, ...other.alsoPayeeKeys],
    });
  }
  return found;
}

/**
 * Find every recurring pattern in a transaction set.
 *
 * `now` is a parameter, not a read of the clock, so the same ledger always
 * produces the same detections in a test — and so "stopped" is a statement
 * about a date the caller chose to stand on.
 */
export function detectRecurring(
  transactions: readonly TransactionLike[],
  now: Date,
  options?: RecurringDetectionOptions
): RecurringDetection[] {
  // Transfers are grouped apart from payments (the header's TRANSFERS note):
  // a standing order to savings is a rhythm, never a commitment to anyone.
  const groups = new Map<string, Group>();
  for (const t of transactions) {
    const kind: RecurringKind | null =
      t.type === 'income' || t.type === 'expense' ? 'payment' : t.type === 'transfer' ? 'transfer' : null;
    if (kind === null) continue;
    if (t.amount === 0) continue;
    const date = t.date instanceof Date ? t.date : new Date(t.date);
    if (Number.isNaN(date.getTime())) continue;
    const direction = recurringDirectionOf(t.amount);
    const payeeKey = normalisePayeeKey(t.description);
    // A payment's key is unchanged from before transfers were detected, so
    // nothing keyed to one moves; a transfer's says what it is.
    const key = kind === 'payment'
      ? `${t.accountId}::${direction}::${payeeKey}`
      : `${t.accountId}::${direction}::transfer::${payeeKey}`;
    const amount = toDecimal(t.amount).abs();
    const row: QualifyingRow = {
      date,
      amount,
      amountKey: amount.toFixed(2),
      description: t.description,
      category: t.category ?? null,
      id: t.id ?? null,
      linkedId: t.linkedTransferId ?? null,
    };
    const group = groups.get(key);
    if (group) group.rows.push(row);
    else {
      groups.set(key, {
        accountId: t.accountId, direction, kind, payeeKey,
        rows: [row], formerLabels: [], formerPayeeKeys: [], alsoPayeeKeys: [], lane: false,
      });
    }
  }

  for (const group of groups.values()) {
    group.rows.sort((a, b) => a.date.getTime() - b.date.getTime());
  }
  splitConcurrentAmounts(groups);
  adoptRelabelledRows(groups);
  stitchRenamedPayees(groups);

  const counterparts = findTransferCounterparts(groups);
  const vouchedUnder = (accountId: string, direction: 'in' | 'out', payeeKeys: readonly string[]): boolean =>
    payeeKeys.some(k => options?.isVouched?.(accountId, direction, k) ?? false);

  const detections: RecurringDetection[] = [];

  for (const [key, group] of groups) {
    const { accountId, direction, kind, payeeKey, rows, formerLabels, formerPayeeKeys } = group;
    const payeeKeys = [payeeKey, ...formerPayeeKeys, ...group.alsoPayeeKeys];
    const counterpart = counterparts.get(key) ?? null;
    // Vouched under ANY of its labels — a Confirm given before the bank
    // renamed the payee still counts; or, for a linked transfer, under the
    // other leg's: one standing order, one verdict.
    const vouched = vouchedUnder(accountId, direction, payeeKeys)
      || (counterpart !== null && vouchedUnder(counterpart.accountId, counterpart.direction, counterpart.payeeKeys));
    if (rows.length < (vouched ? MIN_VOUCHED_PAYMENTS : MIN_PAYMENTS)) continue;

    // Runs of consecutive identical amounts. Only runs of two or more
    // qualify: a sustained figure is what tells a subscription from a shop.
    const runs: QualifyingRow[][] = [];
    let current: QualifyingRow[] = [rows[0]];
    for (let i = 1; i < rows.length; i++) {
      if (rows[i].amountKey === current[current.length - 1].amountKey) {
        current.push(rows[i]);
      } else {
        runs.push(current);
        current = [rows[i]];
      }
    }
    runs.push(current);
    const sustained = runs.filter(run => run.length >= 2);
    let qualifying = sustained.flat();
    // The vouched relaxation: when the amount rule finds too little but the
    // user has said this IS a commitment, every payment counts as it stands.
    const relaxed = qualifying.length < MIN_PAYMENTS && vouched;
    if (relaxed) qualifying = rows;
    // A transfer whose amounts never repeat (a card payment) is admitted by
    // its rhythm alone: every payment counts, and below the dates must hold
    // a weekly, monthly or annual rhythm.
    const byRhythm = !relaxed && kind === 'transfer' && qualifying.length < MIN_PAYMENTS;
    if (byRhythm) qualifying = rows;
    if (qualifying.length < (vouched ? MIN_VOUCHED_PAYMENTS : MIN_PAYMENTS)) continue;

    const intervals: number[] = [];
    for (let i = 1; i < qualifying.length; i++) {
      intervals.push((qualifying[i].date.getTime() - qualifying[i - 1].date.getTime()) / DAY_MS);
    }
    // Same-day duplicates (a split bill, a retried card) are not a rhythm.
    if (intervals.some(days => days < 1)) continue;
    const medianDays = median(intervals);
    const maxDeviation = Math.max(...intervals.map(days => Math.abs(days - medianDays)));
    const { cadence, label, annualFactor } = classifyCadence(medianDays, maxDeviation);
    if (byRhythm && cadence === 'irregular') continue;
    const amountsVary = relaxed || byRhythm;

    const first = qualifying[0];
    const last = qualifying[qualifying.length - 1];
    // Relaxed patterns have no runs to lean on: the current figure is simply
    // the latest payment's, and no price change is claimed — a delta between
    // two figures that were never sustained is not a price change.
    const amount = amountsVary
      ? last.amount
      : sustained[sustained.length - 1][0].amount;

    // Stopped: silence longer than two rhythms. Two, not one — a direct debit
    // that slipped a few days must not be pronounced dead (handover §3.2:
    // never delete a detection silently; stopped is a band, not an absence).
    const silenceDays = (now.getTime() - last.date.getTime()) / DAY_MS;
    const stopped = silenceDays > medianDays * 2;

    // Only a run at a DIFFERENT figure is a price change: two runs of the
    // same amount (a pattern briefly interrupted by a one-off) changed
    // nothing worth announcing.
    const previousRun = !amountsVary && sustained.length >= 2 ? sustained[sustained.length - 2] : null;
    const currentRun = amountsVary ? null : sustained[sustained.length - 1];
    const priceChange: RecurringPriceChange | null =
      previousRun && currentRun && !previousRun[0].amount.equals(amount)
        ? {
            from: previousRun[0].amount,
            to: amount,
            when: currentRun[0].date,
            annualDelta: amount.minus(previousRun[0].amount).times(annualFactor),
          }
        : null;

    detections.push({
      key,
      description: last.description,
      payeeKey,
      payeeKeys,
      formerLabels,
      accountId,
      direction,
      cadence,
      cadenceLabel: label,
      amount,
      annualEquivalent: amount.times(annualFactor),
      count: qualifying.length,
      firstDate: first.date,
      lastDate: last.date,
      nextExpected: stopped ? null : stepRecurringDate(last.date, 1, cadence, medianDays),
      stopped,
      priceChange,
      medianIntervalDays: medianDays,
      relaxed,
      kind,
      amountsVary,
      counterpart,
      amountKeys: group.lane ? [...new Set(rows.map(row => row.amountKey))] : null,
    });
  }

  // Largest commitment first within the caller's own banding.
  return detections.sort((a, b) => b.annualEquivalent.minus(a.annualEquivalent).toNumber());
}
