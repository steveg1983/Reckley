// Runs in Vercel's node runtime as well as the browser (api/_lib/forecast-push.ts):
// every relative import here must carry .js, and none may reach the browser's
// services (see src/test/serverlessImportClosure.test.ts).
import { toDecimal, type DecimalInstance } from './decimal.js';
import { dayOf } from './dayKey.js';
import { confirmedRecurringPatterns } from './confirmedPatterns.js';
import {
  expectedOccurrencesBetween,
  expectedRepeatCadence,
  expectedRepeatIntervalDays,
  expectedRepeatLabel,
} from './expectedRepeat.js';
import type { ExpectedPlanItem, ExpectedSay, ExpectedSayKind, TransactionOrigin } from '../types/index.js';
import {
  normalisePayeeKey,
  recurringDirectionOf,
  stepRecurringDate,
  type RecurringCadence,
  type RecurringDetection,
  type RecurringKind,
} from './recurringDetection.js';

/**
 * WHAT IS EXPECTED: the one answer to "what is expected on this account
 * between these dates", for every surface that shows one (the register's
 * Expected list and the Forecast tab today; the Calendar, the Dashboard and
 * the pushes later).
 *
 * ── A PREDICTION IS NEVER A TRANSACTION (owner, 1-2 Dec 2026) ──────────────
 * Nothing returned here is in the ledger or in any balance, and nothing here
 * writes anything: it reads the rows and the verdicts it is handed. An
 * expected item cannot be ticked, reconciled or edited, because there is
 * nothing to tick. When the real payment arrives the item simply stops being
 * expected.
 *
 * ── TWO SOURCES ─────────────────────────────────────────────────────────────
 * The recurring patterns the user has CONFIRMED (utils/confirmedRecurring):
 * income, spending, and transfers between the user's own accounts (each leg
 * in its own account, `kind: 'transfer'`). And the items the user MADE BY
 * HAND by giving a form a date after today (owner, 2 Dec 2026: "the date
 * decides"); an expected transfer made by hand has a leg in each account.
 *
 * ── THE OWNER'S SAY ABOUT ONE OCCURRENCE (owner, 2 Dec 2026) ───────────────
 * Skip this one, change this one's amount, or put back one that was dropped.
 * Stored per occurrence (the pattern's key without its account prefix, or
 * the hand-made item's id, plus the date) and applied HERE, so every surface
 * that asks what is expected obeys it. A changed amount is exact, never
 * "about". A skipped occurrence is returned apart, uncounted, so the screen
 * can offer its undo.
 *
 * When a pattern's computed dates shift (a payment arrived a day late and the
 * rhythm re-anchored), a say FOLLOWS its occurrence: it applies to the
 * nearest occurrence of the same item within half the rhythm, never more than
 * SAY_REACH_DAYS. One say per occurrence, one occurrence per say. A say that
 * reaches no occurrence does nothing; it is never pruned by a reader, and
 * goes when its account or its hand-made item is deleted. On a transfer
 * between the user's own accounts, a say on one leg is a say on the other
 * leg's nearest occurrence too: one standing order, one say.
 *
 * ── WHEN A HAND-MADE ITEM IS MET (owner, 2 Dec 2026) ────────────────────────
 * Derived here from the real rows, nothing stored. A real row in the same
 * account and direction, dated from MEET_BEFORE_DAYS before to MEET_AFTER_DAYS
 * after the occurrence, meets it when the amount is equal to the penny, or
 * when the payee wording matches whatever the amount (said once, as "came in
 * at X, expected Y"). Nearer date first; one row meets at most one
 * occurrence, and one occurrence is met by at most one row. A met occurrence
 * leaves the list and the forecast. Unmet occurrences older than
 * HAND_MADE_LOOKBACK_DAYS are no longer listed at all.
 *
 * ── A TRANSFER BETWEEN CURRENCIES (owner, 29 Dec 2026) ─────────────────────
 * One figure cannot be both sides, so each side has its own, in its own
 * account's currency: a hand-made one stores about what the other account's
 * side comes to, and a pattern's two sides are two patterns already. Each side
 * is met by a row in its own account. The stored other side is an ESTIMATE (the
 * rate moves before the day), so a row within CONVERTED_TOLERANCE of it meets
 * it too, after every exact and worded match has had its row, and is said once
 * as "came in at X, expected Y". An amount said about one side of a pattern
 * between currencies is about that side only; a skip is about both.
 *
 * ── THE STATES ──────────────────────────────────────────────────────────────
 * A payment three weeks overdue is probably not coming, and adding it today
 * would push a forecast down by money that will not leave. So every
 * occurrence since the last payment is classified by its age (owner, 2 Dec
 * 2026), and every surface, the Calendar's "Due next" included, reads the
 * same states:
 *
 *   upcoming  after today;
 *   due       today;
 *   late      its date has passed, no real payment has arrived, and it is at
 *             most LATE_GRACE_DAYS old. Still likely to come, so the forecast
 *             counts it, on today's date. On screen: "Expected, not yet seen";
 *   dropped   older than that and still unseen. NOT counted; returned apart
 *             so the screen can say so. It does not stop the LATER occurrences
 *             of the same pattern being projected: only detection's own
 *             "stopped" ends a pattern.
 *
 * ── AN OCCURRENCE ENTERED FROM HERE (owner, 2 Dec 2026) ───────────────────
 * "Enter it now" writes a real row that REMEMBERS the occurrence it came from
 * (`origin: 'expected'`, the hand-made item's id or the pattern's subject,
 * and the occurrence's date). That occurrence is met by that row whatever
 * the meeting rule below would say of it, so a row entered with another date
 * or another amount still retires the occurrence it came from. The memory
 * follows its occurrence as a say does (nearest within the say's reach, one
 * each way), and is matched in the row's own account only.
 *
 * ── WHEN A PAYMENT COUNTS AS SEEN ───────────────────────────────────────────
 * Any real row on the account, in the same direction, under any label the
 * pattern has worn, dated within half a rhythm either side of the occurrence.
 * Any amount: the first payment at a new price is not part of the pattern's
 * run yet (detection needs it to repeat), but it IS the payment, and counting
 * the occurrence as well would take the money twice. A real row dated in the
 * future counts the same way, so an entered-ahead payment is not doubled.
 *
 * ── …AND BY ITS AMOUNT, WHATEVER THE WORDS (owner, 4 Dec 2026) ─────────────
 * A payment renamed by one space ("OPENAI" for "OPEN AI") is under no label
 * the pattern has worn, and its occurrence was listed as never having come
 * while the row sat in the same register on the same day. So an occurrence
 * the wording did not see is also met by a row in the same account, of the
 * same kind and direction, at EXACTLY the pattern's figure, dated from
 * MEET_BEFORE_DAYS before to MEET_AFTER_DAYS after it: the rule a hand-made
 * item is met by. Nearer date first; one row, one occurrence, across every
 * pattern and the hand-made items too. Never for a pattern whose amounts vary
 * (it has no exact figure), never by a row that is some confirmed pattern's
 * own payment, and never by a row entered from another occurrence.
 *
 * ── THE RHYTHM ──────────────────────────────────────────────────────────────
 * stepRecurringDate in utils/recurringDetection, the one stepping rule: the
 * first occurrence walked here is exactly the pattern's `nextExpected`.
 *
 * ── THE AMOUNT (owner, 2 Dec 2026) ──────────────────────────────────────────
 * A steady pattern is forecast at its current run's figure, so a price rise
 * carries forward once the new amount has repeated. A pattern whose amounts
 * vary (detection's `amountsVary`: the user's own vouching, or a transfer such
 * as a card payment admitted by its rhythm) is forecast at the MEDIAN of its
 * last six payments and marked `about`.
 */

/** How long an unseen occurrence stays in the forecast (owner, 2 Dec 2026). */
export const LATE_GRACE_DAYS = 7;

/** How many recent payments a varying pattern's figure is the median of. */
export const VARYING_AMOUNT_SAMPLE = 6;

/** The furthest a say follows an occurrence whose computed date moved. */
export const SAY_REACH_DAYS = 7;

/** A real row meets an occurrence by its amount from this many days before it… */
export const MEET_BEFORE_DAYS = 3;
/** …to this many days after it (owner, 2 Dec 2026). */
export const MEET_AFTER_DAYS = 5;

/** How far a converted side may be from its estimate and still be met by it. */
export const CONVERTED_TOLERANCE = 0.05;

/** How far back a hand-made item's unmet occurrences are still listed. */
export const HAND_MADE_LOOKBACK_DAYS = 31;

export type ExpectedState = 'upcoming' | 'due' | 'late' | 'dropped';

/** The say applied to an occurrence: what it says, and its stored id for the undo. */
export interface AppliedSay {
  id: string;
  say: ExpectedSayKind;
}

export interface ExpectedItem {
  /** What the occurrence belongs to: the pattern's key, or `item:` and the hand-made item's id. */
  key: string;
  /** Where it came from: a confirmed pattern, or an item made by hand. */
  source: 'pattern' | 'hand';
  accountId: string;
  /** The day it is expected, YYYY-MM-DD: its OWN date, even when late. */
  date: string;
  /** The payee as the bank last worded it, or as the user wrote it. */
  label: string;
  /** Signed, in the app's sign: money out is negative. Two decimal places. */
  amount: number;
  direction: 'in' | 'out';
  /** The pattern this occurrence is projected from; null for a hand-made item. */
  patternKey: string | null;
  /** The hand-made item; null for a pattern. */
  itemId: string | null;
  /** A payment, or one leg of a transfer between the user's own accounts. */
  kind: RecurringKind;
  /** For a transfer, the account its other leg is in; otherwise null. */
  counterpartAccountId: string | null;
  /**
   * The other leg's figure, a magnitude in ITS account's currency, when it is
   * not simply this one's: a transfer between currencies. Otherwise absent or null.
   */
  counterpartAmount?: number | null;
  cadence: RecurringCadence;
  /** "monthly", or in words when irregular. */
  cadenceLabel: string;
  /** True when the figure is a median of varying payments, not a fixed price. */
  about: boolean;
  state: ExpectedState;
  /** The owner's say about this occurrence, if one reached it. */
  say: AppliedSay | null;
  /** The figure before an amount say changed it; null when unchanged. */
  changedFrom: number | null;
  /**
   * The category a real row entered from this occurrence is filed under: the
   * hand-made item's, or the latest payment's for a pattern. Absent or null
   * when there is none.
   */
  categoryId?: string | null;
  /** For a transfer pattern, the other leg's pattern key; otherwise absent or null. */
  counterpartPatternKey?: string | null;
}

/** A hand-made occurrence a real row met by its wording at another amount. */
export interface ExpectedMetDifferently {
  item: ExpectedItem;
  /** What the real row came in at, signed. */
  actualAmount: number;
}

export interface ExpectedItems {
  /** Upcoming, due and late, in date order (so the late come first). */
  expected: ExpectedItem[];
  /** Unseen for longer than the grace: not in any forecast. Date order. */
  dropped: ExpectedItem[];
  /** Skipped by the owner's say: not in any forecast, listed for the undo. Date order. */
  skipped: ExpectedItem[];
  /** Hand-made occurrences met at another amount in the last week, said once. */
  metDifferently: ExpectedMetDifferently[];
  /** How many confirmed, running patterns the answer was drawn from. */
  patternCount: number;
  /** How many hand-made items the answer was drawn from. */
  handMadeCount: number;
}

export const NOTHING_EXPECTED: ExpectedItems = {
  expected: [],
  dropped: [],
  skipped: [],
  metDifferently: [],
  patternCount: 0,
  handMadeCount: 0,
};

export interface ExpectedSourceTransaction {
  accountId: string;
  description: string;
  amount: number;
  date: Date | string;
  type: string;
  category?: string;
  id?: string;
  linkedTransferId?: string | null;
  /** Where the row came from; `expected` names the occurrence below. */
  origin?: TransactionOrigin | null;
  originExpectedItemId?: string | null;
  originPatternSubject?: string | null;
  originOccurrenceDate?: string | null;
}

export interface ExpectedItemsInput {
  transactions: readonly ExpectedSourceTransaction[];
  /** The stored answer keys of the confirmed patterns (confirmedRecurringKeys). */
  confirmedKeys: ReadonlySet<string>;
  /** The user's LOCAL calendar day, YYYY-MM-DD (todayIsoDay). */
  today: string;
  /** The last day to project into, inclusive, YYYY-MM-DD. */
  until: string;
  /** One account's items only; every account's when omitted. */
  accountId?: string;
  /** The items made by hand. */
  handMade?: readonly ExpectedPlanItem[];
  /** The owner's says about single occurrences. */
  says?: readonly ExpectedSay[];
  /**
   * How two labels on the same day are ordered. The browser hands in the
   * region's order (utils/localeFormat's compareText); the server, which
   * lists nothing, hands in any stable order. Asked for, never imported: the
   * locale lives behind the browser's preferences.
   */
  compareLabels: LabelOrder;
}

/** An ordering of two labels, as Array.prototype.sort reads one. */
export type LabelOrder = (a: string, b: string) => number;

const DAY_MS = 86_400_000;

/** A guard against a malformed rhythm walking forever. */
const MAX_OCCURRENCES = 2000;

const dayParts = (day: string): [number, number, number] => {
  const [year, month, date] = day.split('-').map(Number);
  return [year, month, date];
};

/** A day key plus whole calendar days, through local dates so DST cannot shift it. */
export const addDays = (day: string, days: number): string => {
  const [year, month, date] = dayParts(day);
  return dayOf(new Date(year, month - 1, date + days));
};

/** Whole calendar days from one day key to another (negative when earlier). */
export const daysBetween = (from: string, to: string): number => {
  const [fy, fm, fd] = dayParts(from);
  const [ty, tm, td] = dayParts(to);
  return Math.round((Date.UTC(ty, tm - 1, td) - Date.UTC(fy, fm - 1, fd)) / DAY_MS);
};

/** A day key plus whole months, on `dayOfMonth` clamped to the month's end. */
export const addMonths = (day: string, months: number, dayOfMonth: number): string => {
  const [year, month] = dayParts(day);
  const first = new Date(year, month - 1 + months, 1);
  const lastDate = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate();
  return dayOf(new Date(first.getFullYear(), first.getMonth(), Math.min(dayOfMonth, lastDate)));
};

const dayToLocalDate = (day: string): Date => {
  const [year, month, date] = dayParts(day);
  return new Date(year, month - 1, date);
};

/** The k-th occurrence after the anchor, on the pattern's own rhythm. */
const occurrenceAfter = (anchor: string, k: number, detection: RecurringDetection): string =>
  dayOf(stepRecurringDate(dayToLocalDate(anchor), k, detection.cadence, detection.medianIntervalDays));

interface PaymentRow {
  day: string;
  magnitude: DecimalInstance;
  category: string | null;
}

/** The median of a non-empty list of magnitudes, in Decimal, to the penny. */
const medianMagnitude = (values: readonly DecimalInstance[]): DecimalInstance => {
  const sorted = [...values].sort((a, b) => a.comparedTo(b));
  const mid = Math.floor(sorted.length / 2);
  const median = sorted.length % 2 === 1 ? sorted[mid] : sorted[mid - 1].plus(sorted[mid]).dividedBy(2);
  return median.toDecimalPlaces(2);
};

/** Rows grouped by account, keeping only kinds a pattern can be made of. */
const indexRowsByAccount = (
  transactions: readonly ExpectedSourceTransaction[]
): Map<string, ExpectedSourceTransaction[]> => {
  const byAccount = new Map<string, ExpectedSourceTransaction[]>();
  for (const t of transactions) {
    if ((t.type !== 'income' && t.type !== 'expense' && t.type !== 'transfer') || t.amount === 0) continue;
    const list = byAccount.get(t.accountId);
    if (list) list.push(t);
    else byAccount.set(t.accountId, [t]);
  }
  return byAccount;
};

/** A row of the pattern's kind and direction, whatever it is called. */
const isOfPatternShape = (pattern: RecurringDetection, row: ExpectedSourceTransaction): boolean =>
  (row.type === 'transfer') === (pattern.kind === 'transfer')
  && recurringDirectionOf(row.amount) === pattern.direction;

/**
 * The rows a pattern is made of: its account's, of its shape, under a label
 * it has worn. For one of several commitments at one payee (owner, 4 Dec
 * 2026), only the rows at a figure of its own: the rest are its siblings'.
 */
const ownRowsOf = (
  pattern: RecurringDetection,
  accountRows: readonly ExpectedSourceTransaction[]
): ExpectedSourceTransaction[] => {
  const labels = new Set(pattern.payeeKeys);
  const figures = pattern.amountKeys === null ? null : new Set(pattern.amountKeys);
  return accountRows.filter(t =>
    isOfPatternShape(pattern, t)
    && labels.has(normalisePayeeKey(t.description))
    && (figures === null || figures.has(toDecimal(t.amount).abs().toFixed(2))));
};

/** The real payments a pattern is made of: its account, kind, direction and labels, oldest first. */
const paymentsOf = (
  pattern: RecurringDetection,
  accountRows: readonly ExpectedSourceTransaction[]
): PaymentRow[] =>
  ownRowsOf(pattern, accountRows)
    .map(t => ({ day: dayOf(t.date), magnitude: toDecimal(t.amount).abs(), category: t.category || null }))
    .sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : 0));

/** The rule (owner, 2 Dec 2026): the run's figure, or the median of the last six when the amounts vary. */
const figureFrom = (pattern: RecurringDetection, payments: readonly PaymentRow[]): DecimalInstance =>
  pattern.amountsVary && payments.length > 0
    ? medianMagnitude(payments.slice(-VARYING_AMOUNT_SAMPLE).map(p => p.magnitude))
    : pattern.amount.toDecimalPlaces(2);

/**
 * ONE FIGURE PER PATTERN (owner, 2 Dec 2026): what one occurrence is expected
 * to be, as a magnitude, keyed by the pattern's key. The forecast, the
 * register's Expected list and the Recurring Payments page all read it, so a
 * card payment is "about" the same sum on every screen.
 */
export function patternFigures(
  patterns: readonly RecurringDetection[],
  transactions: readonly ExpectedSourceTransaction[]
): Map<string, DecimalInstance> {
  const byAccount = indexRowsByAccount(transactions);
  return new Map(patterns.map(pattern =>
    [pattern.key, figureFrom(pattern, paymentsOf(pattern, byAccount.get(pattern.accountId) ?? []))]));
}

/**
 * One account's rows, plus the other legs of its linked transfers. The other
 * legs are there only so detection can find this account's counterpart
 * patterns and read a verdict given on the other side (one standing order,
 * one verdict); only this account's patterns are kept.
 */
const scopeToAccount = (
  transactions: readonly ExpectedSourceTransaction[],
  accountId: string
): ExpectedSourceTransaction[] => {
  const own = transactions.filter(t => t.accountId === accountId);
  const ownIds = new Set(own.flatMap(t => (t.id ? [t.id] : [])));
  const linkedIds = new Set(own.flatMap(t => (t.linkedTransferId ? [t.linkedTransferId] : [])));
  if (linkedIds.size === 0 && ownIds.size === 0) return own;
  const otherLegs = transactions.filter(t =>
    t.accountId !== accountId
    && ((t.id !== undefined && linkedIds.has(t.id)) || (t.linkedTransferId != null && ownIds.has(t.linkedTransferId))));
  return otherLegs.length === 0 ? own : [...own, ...otherLegs];
};

/** The pattern's key without its account prefix: what a say about it stores. */
export function patternSubjectOf(patternKey: string, accountId: string): string {
  const prefix = `${accountId}::`;
  return patternKey.startsWith(prefix) ? patternKey.slice(prefix.length) : patternKey;
}

/** The key a hand-made item's occurrences carry. */
export const handMadeKey = (itemId: string): string => `item:${itemId}`;

/** Pennies, a positive magnitude, as a signed figure in the app's sign. */
const signedFromMinor = (minor: number, direction: 'in' | 'out'): DecimalInstance => {
  const magnitude = toDecimal(minor).abs().dividedBy(100).toDecimalPlaces(2);
  return direction === 'out' ? magnitude.negated() : magnitude;
};

/** How far a say may follow an occurrence of a rhythm `intervalDays` long. */
const sayReach = (intervalDays: number): number =>
  intervalDays > 0 ? Math.min(SAY_REACH_DAYS, Math.floor(intervalDays / 2)) : SAY_REACH_DAYS;

const compareDays = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/**
 * Which say reaches which occurrence date: nearest first, one each way. Says
 * listed earlier win a tie, so a leg's own say beats its other leg's.
 */
const pairSays = <T extends { id: string; occurrenceDate: string }>(
  dates: readonly string[],
  says: readonly T[],
  reach: number
): Map<string, T> => {
  const pairs: { date: string; say: T; distance: number; rank: number }[] = [];
  says.forEach((say, rank) => {
    for (const date of dates) {
      const distance = Math.abs(daysBetween(say.occurrenceDate, date));
      if (distance <= reach) pairs.push({ date, say, distance, rank });
    }
  });
  pairs.sort((a, b) => a.distance - b.distance || a.rank - b.rank || compareDays(a.date, b.date));
  const byDate = new Map<string, T>();
  const used = new Set<string>();
  for (const pair of pairs) {
    if (byDate.has(pair.date) || used.has(pair.say.id)) continue;
    byDate.set(pair.date, pair.say);
    used.add(pair.say.id);
  }
  return byDate;
};

/** The state an unseen occurrence is in on `today`. */
const stateOn = (date: string, today: string): ExpectedState => {
  const age = daysBetween(date, today);
  return age < 0 ? 'upcoming' : age === 0 ? 'due' : age <= LATE_GRACE_DAYS ? 'late' : 'dropped';
};

/**
 * The figure an amount say gives one side of a transfer between currencies: it
 * was said in one account, and may carry the other account's side beside it.
 */
const saidFigureFor = (say: ExpectedSay, accountId: string): number | null =>
  say.accountId === accountId ? say.amountMinor : say.counterpartAmountMinor ?? null;

/** An occurrence with the owner's say laid on it; `figure` is the pennies an amount say gives it. */
const withSay = (item: ExpectedItem, say: ExpectedSay | undefined, figure = say?.amountMinor ?? null): ExpectedItem => {
  if (!say) return item;
  const applied: ExpectedItem = { ...item, say: { id: say.id, say: say.say } };
  if (say.say === 'amount' && figure !== null) {
    return {
      ...applied,
      amount: signedFromMinor(figure, item.direction).plus(0).toNumber(),
      about: false,
      changedFrom: item.amount,
    };
  }
  if (say.say === 'keep' && item.state === 'dropped') return { ...applied, state: 'late' };
  return applied;
};

/** One leg of one hand-made occurrence, before meeting is decided. */
interface HandMadeLeg {
  item: ExpectedItem;
  description: string;
  /** The other account's side of a transfer between currencies: its figure is an estimate. */
  converted: boolean;
}

/**
 * The hand-made items' occurrences, from the lookback to `until`, each leg in
 * its own account, with the says laid on.
 */
const handMadeLegs = (
  items: readonly ExpectedPlanItem[],
  says: readonly ExpectedSay[],
  today: string,
  until: string,
  accountId: string | undefined
): HandMadeLeg[] => {
  const from = addDays(today, -HAND_MADE_LOOKBACK_DAYS);
  const legs: HandMadeLeg[] = [];
  for (const plan of items) {
    const dates = expectedOccurrencesBetween(plan, from, until);
    if (dates.length === 0) continue;
    const paired = pairSays(
      dates,
      says.filter(say => say.expectedItemId === plan.id),
      sayReach(expectedRepeatIntervalDays(plan.repeats))
    );
    const otherMinor = plan.counterpartAmountMinor ?? null;
    const sides: { account: string; direction: 'in' | 'out'; other: string | null; minor: number; converted: boolean }[] = [
      { account: plan.accountId, direction: plan.direction, other: plan.counterpartAccountId, minor: plan.amountMinor, converted: false },
    ];
    if (plan.counterpartAccountId !== null) {
      sides.push({
        account: plan.counterpartAccountId,
        direction: plan.direction === 'out' ? 'in' : 'out',
        other: plan.accountId,
        minor: otherMinor ?? plan.amountMinor,
        converted: otherMinor !== null,
      });
    }
    for (const side of sides) {
      if (accountId !== undefined && side.account !== accountId) continue;
      for (const date of dates) {
        const say = paired.get(date);
        // Each side's own figure, once either the item or the say has two.
        const twoFigures = otherMinor !== null || say?.counterpartAmountMinor != null;
        const otherSide = side.account === plan.accountId ? otherMinor ?? plan.amountMinor : plan.amountMinor;
        const otherSaid = say && twoFigures && side.other !== null ? saidFigureFor(say, side.other) : null;
        const base: ExpectedItem = {
          key: handMadeKey(plan.id),
          source: 'hand',
          accountId: side.account,
          date,
          label: plan.description,
          amount: signedFromMinor(side.minor, side.direction).plus(0).toNumber(),
          direction: side.direction,
          patternKey: null,
          itemId: plan.id,
          kind: side.other === null ? 'payment' : 'transfer',
          counterpartAccountId: side.other,
          counterpartAmount: twoFigures && side.other !== null
            ? signedFromMinor(otherSaid ?? otherSide, 'in').toNumber()
            : null,
          cadence: expectedRepeatCadence(plan.repeats),
          cadenceLabel: expectedRepeatLabel(plan.repeats),
          about: side.converted,
          state: stateOn(date, today),
          say: null,
          changedFrom: null,
          categoryId: plan.categoryId,
          counterpartPatternKey: null,
        };
        legs.push({
          item: withSay(base, say, say && twoFigures ? saidFigureFor(say, side.account) : undefined),
          description: plan.description,
          converted: side.converted,
        });
      }
    }
  }
  return legs;
};

interface Meeting {
  exact: boolean;
  actualAmount: number;
}

/**
 * Which hand-made legs real rows have met, and how (owner, 2 Dec 2026), keyed
 * by leg index. Nearer date first, then the penny before the wording, and a
 * converted side's near miss only after all of those; each row meets one leg at
 * most and each leg is met by one row at most.
 */
const meetHandMade = (
  legs: readonly HandMadeLeg[],
  rowsByAccount: ReadonlyMap<string, readonly ExpectedSourceTransaction[]>,
  alreadyMet: ReadonlySet<number>,
  usedRows: ReadonlySet<ExpectedSourceTransaction>
): Map<number, Meeting> => {
  const candidates: { leg: number; row: number; near: boolean; distance: number; rowDay: string; meeting: Meeting }[] = [];
  const rowIndex = new Map<ExpectedSourceTransaction, number>();
  legs.forEach((leg, legIndex) => {
    if (alreadyMet.has(legIndex)) return;
    const expected = toDecimal(leg.item.amount).abs().toDecimalPlaces(2);
    const wording = normalisePayeeKey(leg.description);
    for (const row of rowsByAccount.get(leg.item.accountId) ?? []) {
      if (usedRows.has(row)) continue;
      if (recurringDirectionOf(row.amount) !== leg.item.direction) continue;
      const rowDay = dayOf(row.date);
      const offset = daysBetween(leg.item.date, rowDay);
      if (offset < -MEET_BEFORE_DAYS || offset > MEET_AFTER_DAYS) continue;
      const actual = toDecimal(row.amount).abs().toDecimalPlaces(2);
      const exact = actual.equals(expected);
      const worded = wording !== '' && normalisePayeeKey(row.description) === wording;
      const near = !exact && !worded;
      if (near && !(leg.converted && actual.minus(expected).abs().lessThanOrEqualTo(expected.times(CONVERTED_TOLERANCE)))) continue;
      let index = rowIndex.get(row);
      if (index === undefined) {
        index = rowIndex.size;
        rowIndex.set(row, index);
      }
      candidates.push({ leg: legIndex, row: index, near, distance: Math.abs(offset), rowDay, meeting: { exact, actualAmount: row.amount } });
    }
  });
  candidates.sort((a, b) =>
    Number(a.near) - Number(b.near)
    || a.distance - b.distance
    || Number(b.meeting.exact) - Number(a.meeting.exact)
    || compareDays(legs[a.leg].item.date, legs[b.leg].item.date)
    || compareDays(a.rowDay, b.rowDay)
    || a.leg - b.leg
    || a.row - b.row);
  const met = new Map<number, Meeting>();
  const takenRows = new Set<number>();
  for (const candidate of candidates) {
    if (met.has(candidate.leg) || takenRows.has(candidate.row)) continue;
    met.set(candidate.leg, candidate.meeting);
    takenRows.add(candidate.row);
  }
  return met;
};

/**
 * Which of a steady pattern's unseen occurrences a row has met by its amount
 * alone (owner, 4 Dec 2026): the dates met, and the rows that met them.
 * Nearer date first, then the earlier occurrence, then the earlier row.
 */
const meetPatternByAmount = (
  pattern: RecurringDetection,
  magnitude: DecimalInstance,
  unseen: readonly string[],
  accountRows: readonly ExpectedSourceTransaction[],
  unavailable: ReadonlySet<ExpectedSourceTransaction>
): Map<string, ExpectedSourceTransaction> => {
  const met = new Map<string, ExpectedSourceTransaction>();
  if (pattern.amountsVary || unseen.length === 0) return met;
  const candidates: { date: string; row: ExpectedSourceTransaction; rowDay: string; distance: number; order: number }[] = [];
  accountRows.forEach((row, order) => {
    if (unavailable.has(row) || row.origin === 'expected' || !isOfPatternShape(pattern, row)) return;
    if (!toDecimal(row.amount).abs().toDecimalPlaces(2).equals(magnitude)) return;
    const rowDay = dayOf(row.date);
    for (const date of unseen) {
      const offset = daysBetween(date, rowDay);
      if (offset < -MEET_BEFORE_DAYS || offset > MEET_AFTER_DAYS) continue;
      candidates.push({ date, row, rowDay, distance: Math.abs(offset), order });
    }
  });
  candidates.sort((a, b) =>
    a.distance - b.distance
    || compareDays(a.date, b.date)
    || compareDays(a.rowDay, b.rowDay)
    || a.order - b.order);
  const taken = new Set<ExpectedSourceTransaction>();
  for (const candidate of candidates) {
    if (met.has(candidate.date) || taken.has(candidate.row)) continue;
    met.set(candidate.date, candidate.row);
    taken.add(candidate.row);
  }
  return met;
};

/** A real row's memory of the occurrence it was entered from, in the shape the pairing reads. */
interface EnteredFrom {
  id: string;
  occurrenceDate: string;
  row: ExpectedSourceTransaction;
}

/** The rows entered from an expected occurrence, each with the date it remembers. */
const enteredRowsOf = (transactions: readonly ExpectedSourceTransaction[]): EnteredFrom[] =>
  transactions.flatMap((row, index) =>
    row.origin === 'expected' && row.originOccurrenceDate
      ? [{ id: row.id ?? `entered-${index}`, occurrenceDate: row.originOccurrenceDate, row }]
      : []);

/**
 * What the other side of a transfer pattern last came to, a magnitude, when
 * its two sides are different figures: only a transfer between currencies has
 * those, because every engine refuses to link unequal sides in one currency.
 */
const otherSideOf = (
  pattern: RecurringDetection,
  accountRows: readonly ExpectedSourceTransaction[],
  legsByLink: ReadonlyMap<string, ExpectedSourceTransaction>
): DecimalInstance | null => {
  if (!pattern.counterpart) return null;
  let latest: { day: string; figure: DecimalInstance } | null = null;
  for (const row of ownRowsOf(pattern, accountRows)) {
    const other = (row.linkedTransferId ? legsByLink.get(row.linkedTransferId) : undefined)
      ?? (row.id ? legsByLink.get(`to:${row.id}`) : undefined);
    if (!other || other.accountId !== pattern.counterpart.accountId) continue;
    const day = dayOf(row.date);
    const figure = toDecimal(other.amount).abs().toDecimalPlaces(2);
    if (figure.equals(toDecimal(row.amount).abs().toDecimalPlaces(2))) continue;
    if (latest === null || day >= latest.day) latest = { day, figure };
  }
  return latest?.figure ?? null;
};

/** Rows by their own id, and (prefixed) by the row they are linked to: a link may be stored on either side. */
const indexLegs = (transactions: readonly ExpectedSourceTransaction[]): Map<string, ExpectedSourceTransaction> => {
  const legs = new Map<string, ExpectedSourceTransaction>();
  for (const row of transactions) {
    if (row.id) legs.set(row.id, row);
    if (row.linkedTransferId) legs.set(`to:${row.linkedTransferId}`, row);
  }
  return legs;
};

export function selectExpectedItems(input: ExpectedItemsInput): ExpectedItems {
  const { confirmedKeys, today, until, accountId } = input;
  const says = input.says ?? [];
  const transactions = accountId === undefined ? input.transactions : scopeToAccount(input.transactions, accountId);

  const patterns = confirmedRecurringPatterns(transactions, confirmedKeys, dayToLocalDate(today))
    .filter(pattern => accountId === undefined || pattern.accountId === accountId);

  // The real payments each pattern could be met by, read once per account.
  const rowsByAccount = indexRowsByAccount(transactions);
  // Read only for a pattern that has another side.
  const legsByLink = indexLegs(patterns.some(pattern => pattern.counterpart) ? transactions : []);
  // The rows "Enter it now" wrote, which meet the occurrence they remember.
  const entered = enteredRowsOf(transactions);
  // Rows that are some pattern's own payments, or have met an occurrence by
  // their amount: neither can meet another by its amount.
  const spokenFor = new Set<ExpectedSourceTransaction>(
    patterns.flatMap(pattern => ownRowsOf(pattern, rowsByAccount.get(pattern.accountId) ?? [])));
  const metByAmountRows = new Set<ExpectedSourceTransaction>();

  const expected: ExpectedItem[] = [];
  const dropped: ExpectedItem[] = [];
  const skipped: ExpectedItem[] = [];
  const metDifferently: ExpectedMetDifferently[] = [];

  const place = (item: ExpectedItem): void => {
    if (item.say?.say === 'skip') skipped.push(item);
    else if (item.state === 'dropped') dropped.push(item);
    else expected.push(item);
  };

  const saysAbout = (subject: string, account: string): ExpectedSay[] =>
    says.filter(say => say.expectedItemId === null && say.accountId === account && say.patternSubject === subject);

  for (const pattern of patterns) {
    const accountRows = rowsByAccount.get(pattern.accountId) ?? [];
    const payments = paymentsOf(pattern, accountRows);
    const magnitude = figureFrom(pattern, payments);
    const amount = (pattern.direction === 'out' ? magnitude.negated() : magnitude).plus(0).toNumber();
    const halfRhythm = pattern.medianIntervalDays / 2;
    if (!(halfRhythm > 0)) continue;

    const anchor = dayOf(pattern.lastDate);
    const walked: string[] = [];
    const seenDates = new Set<string>();
    for (let k = 1; k <= MAX_OCCURRENCES; k++) {
      const date = occurrenceAfter(anchor, k, pattern);
      if (date > until && date > today) break;
      walked.push(date);
      const seen = payments.some(p => {
        const offset = daysBetween(date, p.day);
        return offset > -halfRhythm && offset <= halfRhythm;
      });
      if (seen) seenDates.add(date);
    }
    // An occurrence a row was entered from is met by that row, whatever its date or amount.
    const subject = patternSubjectOf(pattern.key, pattern.accountId);
    const metByEntry = pairSays(
      walked,
      entered.filter(entry => entry.row.accountId === pattern.accountId && entry.row.originPatternSubject === subject),
      sayReach(pattern.medianIntervalDays)
    );
    const unworded = walked.filter(date => !seenDates.has(date) && !metByEntry.has(date));
    const metByAmount = meetPatternByAmount(pattern, magnitude, unworded, accountRows, spokenFor);
    for (const row of metByAmount.values()) {
      spokenFor.add(row);
      metByAmountRows.add(row);
    }
    const unseen = unworded.filter(date => !metByAmount.has(date));
    const latestCategory = payments.length > 0 ? payments[payments.length - 1].category : null;

    // A leg's own says first, so they win a tie with the other leg's.
    const counterpart = pattern.counterpart;
    const otherSide = otherSideOf(pattern, accountRows, legsByLink);
    const otherSays = counterpart ? saysAbout(patternSubjectOf(counterpart.key, counterpart.accountId), counterpart.accountId) : [];
    const paired = pairSays(unseen, [
      ...saysAbout(subject, pattern.accountId),
      // A figure said about the other side is in the other side's currency.
      ...(otherSide === null ? otherSays : otherSays.filter(say => say.say !== 'amount')),
    ], sayReach(pattern.medianIntervalDays));

    for (const date of unseen) {
      place(withSay({
        key: pattern.key,
        source: 'pattern',
        accountId: pattern.accountId,
        date,
        label: pattern.description,
        amount,
        direction: pattern.direction,
        patternKey: pattern.key,
        itemId: null,
        kind: pattern.kind,
        counterpartAccountId: pattern.counterpart?.accountId ?? null,
        counterpartAmount: otherSide?.toNumber() ?? null,
        cadence: pattern.cadence,
        cadenceLabel: pattern.cadenceLabel,
        about: pattern.amountsVary,
        state: stateOn(date, today),
        say: null,
        changedFrom: null,
        categoryId: latestCategory,
        counterpartPatternKey: counterpart?.key ?? null,
      }, paired.get(date)));
    }
  }

  const handMade = input.handMade ?? [];
  const legs = handMadeLegs(handMade, says, today, until, accountId);

  // Legs met by the row entered from them: one row each way, per item and account.
  const metByEntry = new Set<number>();
  const usedRows = new Set<ExpectedSourceTransaction>(metByAmountRows);
  const legsByItemAccount = new Map<string, number[]>();
  legs.forEach((leg, index) => {
    const groupKey = `${leg.item.itemId ?? ''}|${leg.item.accountId}`;
    const group = legsByItemAccount.get(groupKey);
    if (group) group.push(index);
    else legsByItemAccount.set(groupKey, [index]);
  });
  for (const group of legsByItemAccount.values()) {
    const first = legs[group[0]].item;
    const plan = handMade.find(candidate => candidate.id === first.itemId);
    if (!plan) continue;
    const paired = pairSays(
      group.map(index => legs[index].item.date),
      entered.filter(entry => entry.row.accountId === first.accountId && entry.row.originExpectedItemId === plan.id),
      sayReach(expectedRepeatIntervalDays(plan.repeats))
    );
    for (const index of group) {
      const entry = paired.get(legs[index].item.date);
      if (!entry) continue;
      metByEntry.add(index);
      usedRows.add(entry.row);
    }
  }

  const met = meetHandMade(legs, rowsByAccount, metByEntry, usedRows);
  legs.forEach((leg, index) => {
    if (metByEntry.has(index)) return;
    const meeting = met.get(index);
    if (!meeting) {
      place(leg.item);
    } else if (!meeting.exact && daysBetween(leg.item.date, today) <= LATE_GRACE_DAYS) {
      metDifferently.push({ item: leg.item, actualAmount: meeting.actualAmount });
    }
  });

  const byDate = (a: ExpectedItem, b: ExpectedItem): number =>
    compareDays(a.date, b.date) || input.compareLabels(a.label, b.label);
  return {
    expected: expected.sort(byDate),
    dropped: dropped.sort(byDate),
    skipped: skipped.sort(byDate),
    metDifferently: metDifferently.sort((a, b) => byDate(a.item, b.item)),
    patternCount: patterns.length,
    handMadeCount: new Set(legs.map(leg => leg.item.itemId)).size,
  };
}

/** The sum of some items' amounts, in Decimal: never a float fold over money. */
export const expectedTotal = (items: readonly Pick<ExpectedItem, 'amount'>[]): number =>
  items.reduce((sum, item) => sum.plus(toDecimal(item.amount)), toDecimal(0)).toDecimalPlaces(2).plus(0).toNumber();
