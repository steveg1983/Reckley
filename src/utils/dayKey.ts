/**
 * A calendar day as YYYY-MM-DD, with no imports.
 *
 * Lifted out of utils/plWindow (3 Dec 2026) because the forecast reads a
 * row's day with it, and the server now runs the forecast
 * (api/_lib/forecast-push.ts): plWindow reaches the date formatter and,
 * through it, the browser's preferences service, which a serverless function
 * must never load. plWindow re-exports `dayOf`, so nothing that imported it
 * from there has moved.
 */

export const isoDay = (year: number, month1: number, day: number): string =>
  `${year}-${String(month1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;

/**
 * A row's day as YYYY-MM-DD. A string is sliced, never parsed; a Date reads
 * its LOCAL day, matching how the rest of the app renders it.
 */
export const dayOf = (date: Date | string): string =>
  typeof date === 'string'
    ? date.slice(0, 10)
    : isoDay(date.getFullYear(), date.getMonth() + 1, date.getDate());

/** YYYY-MM-DD days, earliest first. Days are digits, so no language's order is involved. */
export const compareDays = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/**
 * Whether this device is WEST of Greenwich for any of the year. There, UTC
 * midnight on 1 March is still the evening of 28 February.
 *
 * Asked of both halves of the year, so a place on GMT for half of it (the
 * Azores) holds every day the same way and days stay whole days apart.
 */
export const isWestOfGreenwich = (): boolean =>
  new Date(2026, 0, 1).getTimezoneOffset() > 0 || new Date(2026, 6, 1).getTimezoneOffset() > 0;

/**
 * THE DATE A FORM HANDS THE LEDGER for a day picked as YYYY-MM-DD.
 *
 * A ledger day is held as a Date and written back by its UTC day
 * (utils/futureDate says why), and most screens read its LOCAL day. Both must
 * be the day itself. UTC midnight does that from London eastwards. West of it
 * UTC midnight is the day before, so 1 March was shown, and counted, as
 * 28 February (30 Dec 2026): there a day is held at UTC MIDDAY, which is the
 * same calendar day everywhere from UTC-12 to UTC.
 *
 * `new Date(`${day}T00:00:00`)` is LOCAL midnight, which in British Summer
 * Time is 23:00 the day before in UTC: a holding bought in summer was stored a
 * day early, with both sides of its cash leg (26 Dec 2026).
 */
export const ledgerDate = (day: string): Date =>
  new Date(`${day}T${isWestOfGreenwich() ? '12' : '00'}:00:00.000Z`);

const DAY_ONLY = /^\d{4}-\d{2}-\d{2}$/;

/**
 * A stored value as a Date: a bare day is a {@link ledgerDate}, and a moment
 * is that moment. What `new Date(value)` should be wherever the value may be a
 * bare day.
 */
export const dateFrom = (value: Date | string | number): Date =>
  typeof value === 'string' && DAY_ONLY.test(value) ? ledgerDate(value) : new Date(value);

/**
 * The same, for a value KNOWN to be a ledger day whatever shape it is in. A
 * browser's store keeps a day as the moment it was held at, so one saved in
 * London and opened in New York has to be held again. East of Greenwich a Date
 * is handed back untouched.
 */
export const asLedgerDate = (value: Date | string | number): Date => {
  const date = value instanceof Date ? value : dateFrom(value);
  if (Number.isNaN(date.getTime()) || !isWestOfGreenwich()) return date;
  return ledgerDate(date.toISOString().slice(0, 10));
};

/** The ledger day of a row or of a {@link ledgerDate}: the other direction of the same rule. */
export const ledgerDayOf = (date: Date | string): string =>
  typeof date === 'string' ? date.slice(0, 10) : date.toISOString().slice(0, 10);
