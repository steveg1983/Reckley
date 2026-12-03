// Runs in Vercel's node runtime as well as the browser (api/_lib/forecast-push.ts):
// every relative import here must carry .js, and none may reach the browser's
// services (see src/test/serverlessImportClosure.test.ts).
import { toDecimal } from './decimal.js';
import { dayOf } from './dayKey.js';
import { isPastWarningLine, warningLineLevel, type WarningLineAccount } from './warningLine.js';
import { addDays, daysBetween, type ExpectedItem, type LabelOrder } from './expectedItems.js';

/**
 * ONE ACCOUNT'S FORECAST BALANCE, day by day (owner, 1-2 Dec 2026).
 *
 * A forecast, never a balance: nothing here is written anywhere, and the real
 * balance on every other screen is untouched by it.
 *
 * ── WHERE IT STARTS ─────────────────────────────────────────────────────────
 * The opening balance plus every real row dated ON OR BEFORE today, the
 * user's local day. Not the account's balance as the rest of the app reads
 * it: a real row can be dated in the future today and every balance counts
 * it, and a forecast that started from a figure already holding next month's
 * rent would take the rent twice. Those rows are real (the user entered them),
 * so they join the line on their OWN dates instead.
 *
 * Then the bank's pending total, where the bank reports one: those items are
 * true and not yet posted, so they will land, and they are already in the
 * app's sign (a card purchase is negative).
 *
 * ── WHAT "LOWEST" MEANS ON A CARD OR A LOAN ─────────────────────────────────
 * The app signs every balance the same way: money you hold is positive, money
 * you owe is negative, so a card with £400 spent on it reads −£400. The lowest
 * point is therefore always the WORST point, on every kind of account: on a
 * current account the least money, on a card or a loan the most owed. The
 * warning line follows the same sign through warningLineLevel (a card's line
 * is crossed at −threshold), so "past the line" and "lowest" never pull in
 * opposite directions.
 *
 * ── HOW A DAY IS MEASURED ───────────────────────────────────────────────────
 * At its end, after everything dated that day, as a bank statement reads.
 * Within a day the order is fixed (late items, then entered rows, then
 * expected items, then by name) only so that the running figure beside each
 * listed item is stable from one render to the next.
 */

export type ForecastLineKind = 'late' | 'entered' | 'expected';

export interface ForecastLine {
  /** The day this item moves the line: a late item is placed on today. */
  date: string;
  /** The day it was due, for a late item; the same as `date` otherwise. */
  dueDate: string;
  kind: ForecastLineKind;
  label: string;
  /** Signed, the app's sign. */
  amount: number;
  /** A median of varying payments, not a fixed price. */
  about: boolean;
  /** The forecast balance once this item has landed. */
  balance: number;
  /** The expected occurrence this line is, so a screen can offer its say; null for an entered row. */
  expected: ExpectedItem | null;
}

export interface ForecastPoint {
  date: string;
  balance: number;
}

export interface BalanceForecast {
  /** Opening balance plus real rows dated on or before today. */
  balanceToday: number;
  /** The bank's pending total, or null where the bank reports none. */
  pendingTotal: number | null;
  /** Where the line starts: today's balance plus the pending total. */
  startingBalance: number;
  /** Every item the line is made from, in date order. */
  lines: ForecastLine[];
  /** One point per day from today to the horizon, each at the day's end. */
  series: ForecastPoint[];
  /** The worst point on the line, the earliest if it recurs. */
  lowest: ForecastPoint;
  /** The account's warning line as a balance, or null when it has none. */
  warningLevel: number | null;
  /** The first day the line is past the warning line, or null. */
  firstPastWarning: string | null;
}

export interface ForecastAccount extends WarningLineAccount {
  id: string;
  openingBalance?: number;
}

export interface ForecastTransaction {
  accountId: string;
  description: string;
  amount: number;
  date: Date | string;
}

export interface BalanceForecastInput {
  account: ForecastAccount;
  transactions: readonly ForecastTransaction[];
  /** From selectExpectedItems; dropped items are never handed in. */
  expected: readonly ExpectedItem[];
  pendingTotal: number | null;
  /** The user's local day, YYYY-MM-DD. */
  today: string;
  /** The horizon's last day, inclusive. */
  until: string;
  /** How two items of one kind on one day are ordered (see ExpectedItemsInput). */
  compareLabels: LabelOrder;
}

/**
 * The Forecast tab's first horizon, in days. The Dashboard's warning builds
 * over the same span (utils/forecastWarning), so the two read one forecast.
 */
export const FORECAST_TAB_DAYS = 90;

const KIND_ORDER: Record<ForecastLineKind, number> = { late: 0, entered: 1, expected: 2 };

export function forecastBalance(input: BalanceForecastInput): BalanceForecast {
  const { account, today, until, pendingTotal } = input;

  let balanceToday = toDecimal(account.openingBalance ?? 0);
  const entered: Omit<ForecastLine, 'balance'>[] = [];
  for (const row of input.transactions) {
    if (row.accountId !== account.id) continue;
    const day = dayOf(row.date);
    if (day <= today) {
      balanceToday = balanceToday.plus(toDecimal(row.amount));
    } else if (day <= until) {
      entered.push({ date: day, dueDate: day, kind: 'entered', label: row.description, amount: row.amount, about: false, expected: null });
    }
  }

  const projected: Omit<ForecastLine, 'balance'>[] = [];
  for (const item of input.expected) {
    if (item.accountId !== account.id || item.state === 'dropped') continue;
    if (item.state === 'late') {
      // Still likely to come, so counted, and on today: it has not left yet,
      // and today is the earliest it now can.
      projected.push({ date: today, dueDate: item.date, kind: 'late', label: item.label, amount: item.amount, about: item.about, expected: item });
    } else if (item.date <= until) {
      projected.push({ date: item.date, dueDate: item.date, kind: 'expected', label: item.label, amount: item.amount, about: item.about, expected: item });
    }
  }

  const ordered = [...entered, ...projected].sort((a, b) =>
    (a.date < b.date ? -1 : a.date > b.date ? 1 : 0)
    || KIND_ORDER[a.kind] - KIND_ORDER[b.kind]
    || input.compareLabels(a.label, b.label)
  );

  const startingBalance = balanceToday.plus(toDecimal(pendingTotal ?? 0));
  let running = startingBalance;
  const lines: ForecastLine[] = ordered.map(line => {
    running = running.plus(toDecimal(line.amount));
    return { ...line, balance: running.toNumber() };
  });

  // The day-end series: walk the days, taking each line on its own day.
  const series: ForecastPoint[] = [];
  const dayCount = Math.max(0, daysBetween(today, until));
  let cursor = 0;
  let dayEnd = startingBalance;
  for (let offset = 0; offset <= dayCount; offset++) {
    const day = addDays(today, offset);
    while (cursor < lines.length && lines[cursor].date <= day) {
      dayEnd = dayEnd.plus(toDecimal(lines[cursor].amount));
      cursor++;
    }
    series.push({ date: day, balance: dayEnd.toNumber() });
  }

  let lowest = series[0];
  for (const point of series) {
    if (point.balance < lowest.balance) lowest = point;
  }
  const crossing = series.find(point => isPastWarningLine(account, point.balance));

  return {
    balanceToday: balanceToday.toNumber(),
    pendingTotal,
    startingBalance: startingBalance.toNumber(),
    lines,
    series,
    lowest,
    warningLevel: warningLineLevel(account),
    firstPastWarning: crossing ? crossing.date : null,
  };
}

/**
 * Which side of the lowest point its chart label belongs on: to the left when
 * the point is in the right-hand half of the line, to the right otherwise.
 * Centred under a point on the last day, the label was clipped by the plot's
 * edge and read "Lowes" (2 Dec 2026).
 */
export function lowestPointLabelSide(forecast: Pick<BalanceForecast, 'series' | 'lowest'>): 'left' | 'right' {
  const index = forecast.series.findIndex(point => point.date === forecast.lowest.date);
  return index > (forecast.series.length - 1) / 2 ? 'left' : 'right';
}
