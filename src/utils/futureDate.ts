/**
 * NO TRANSACTION AFTER TODAY.
 *
 * The owner's ruling (1 to 2 Dec 2026): "Nothing with a forward date can impact
 * today's real balance." A transaction records money that HAS moved, so a real
 * one can never be dated after today. An audit on 1 Dec found every entry point
 * accepting a future date, and every balance, the reconcile list and its sums
 * counting such a row. This module is the one statement of the rule, and every
 * place that creates or re-dates a transaction asks it rather than keeping its
 * own comparison, so the entry points cannot drift apart.
 *
 * ── TODAY IS THE PERSON'S LOCAL DAY ────────────────────────────────────────
 * `todayIsoDay` reads the local calendar parts, never `toISOString()`: that is
 * the UTC day, which in British Summer Time is yesterday for the first hour
 * after midnight, and anywhere east of Greenwich is yesterday for longer.
 *
 * ── A ROW'S DAY IS THE DAY IT IS STORED UNDER ──────────────────────────────
 * The app holds a transaction's date as a Date at UTC midnight (that is what
 * `new Date('2026-12-02')` builds, and what the database's `date` column hands
 * back), and writes it back by its UTC day. So a Date is read here by its UTC
 * day: the day the ledger will record. A caller holding the form's own
 * 'YYYY-MM-DD' string should pass the string, which is read as written.
 *
 * ── THE SERVER HAS NO "WHERE THE PERSON IS" ────────────────────────────────
 * `isoDayIn` names the calendar day in a given IANA zone, for code that runs
 * on a server and so cannot read the person's clock. The app is UK-only for
 * now; the connector asks it for Europe/London.
 *
 * This file imports nothing, on purpose: the API project (Node stripping
 * types, NodeNext resolution) imports it directly.
 */

/** The one sentence a person is shown when a date after today is refused. */
export const FUTURE_DATE_MESSAGE =
  'That date is after today. A transaction records money that has moved, so choose today or an earlier day.';

/**
 * Said in the editor when the row open in it is ALREADY dated after today,
 * from before the rule existed. Such a row must not trap its owner: anything
 * else about it can still be changed and saved, and only a new date is held to
 * the rule.
 */
export const FUTURE_DATED_ROW_NOTE =
  'This transaction is dated after today. You can still change anything else and save it; a new date must be today or an earlier day.';

/**
 * Said under the list of rows an import left out for being dated after today
 * (utils/statementFutureRows, and the Microsoft Money migration and history
 * import). The same words in every importer, so a person who meets it in one
 * recognises it in the next. "The file", not "the statement": a Money file is
 * a whole ledger, not a statement.
 */
export const FUTURE_ROWS_LEFT_OUT =
  'A transaction records money that has moved, so these are not imported. Once the money has moved, import the file again or add them by hand.';

/** The zone the server reads "today" in while the app is UK-only. */
export const SERVER_TIME_ZONE = 'Europe/London';

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Today, where the user is, as a calendar day.
 *
 * Local parts rather than toISOString().slice(0, 10): the latter is the UTC
 * day, which is yesterday for anyone far enough east in the morning, and for
 * everyone in Britain for the first hour of a summer day.
 */
export const todayIsoDay = (now: Date = new Date()): string => {
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${now.getFullYear()}-${month}-${day}`;
};

/**
 * The calendar day an instant falls on in `timeZone`, as YYYY-MM-DD.
 *
 * Through Intl rather than offset arithmetic, so the clock change is the
 * runtime's problem and not this function's.
 */
export function isoDayIn(timeZone: string, now: Date = new Date()): string {
  // No locale: only the numeric year, month and day parts are read, by type,
  // never their order, and Latin digits are asked for so any runtime locale
  // yields the same string. The region setting governs what is SHOWN; this
  // is not shown.
  const parts = new Intl.DateTimeFormat(undefined, {
    timeZone,
    numberingSystem: 'latn',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now);
  const part = (type: 'year' | 'month' | 'day'): string =>
    parts.find(candidate => candidate.type === type)?.value ?? '';
  return `${part('year')}-${part('month')}-${part('day')}`;
}

/**
 * The day a transaction date will be recorded under, or null when it cannot
 * be read as one. See the header for why a Date is read by its UTC day.
 */
export function transactionDayOf(value: Date | string | number | null | undefined): string | null {
  if (value === null || value === undefined) return null;
  if (typeof value === 'string') {
    const head = value.slice(0, 10);
    return ISO_DAY.test(head) ? head : null;
  }
  const date = typeof value === 'number' ? new Date(value) : value;
  const ms = date.getTime();
  if (!Number.isFinite(ms)) return null;
  return date.toISOString().slice(0, 10);
}

/**
 * True when `value` is a day after `today`. A value that cannot be read as a
 * day is not "after today": refusing it is the format check's job, which
 * says something more useful than this rule could.
 */
export function isAfterToday(
  value: Date | string | number | null | undefined,
  today: string = todayIsoDay()
): boolean {
  const day = transactionDayOf(value);
  return day !== null && day > today;
}

/**
 * The refusal for a date a person has SET, or null when it may stand.
 *
 * `unchangedFrom` is the date the row already carries, when there is one. A
 * row that was future-dated before the rule existed keeps its date through an
 * edit of anything else; only setting a date, or moving one, to a day after
 * today is refused.
 */
export function futureDateRefusal(
  value: Date | string | null | undefined,
  options: { today?: string; unchangedFrom?: Date | string | null } = {}
): string | null {
  const today = options.today ?? todayIsoDay();
  if (!isAfterToday(value, today)) return null;
  if (options.unchangedFrom !== undefined && options.unchangedFrom !== null) {
    const before = transactionDayOf(options.unchangedFrom);
    if (before !== null && before === transactionDayOf(value)) return null;
  }
  return FUTURE_DATE_MESSAGE;
}
