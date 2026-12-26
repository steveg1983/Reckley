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

/**
 * THE DATE A FORM HANDS THE LEDGER for a day picked as YYYY-MM-DD.
 *
 * The app holds a ledger day as a Date at UTC midnight and writes it back by
 * its UTC day (utils/futureDate says why). `new Date(`${day}T00:00:00`)` is
 * LOCAL midnight, which in British Summer Time is 23:00 the day before in
 * UTC: a holding bought in summer was stored a day early, with both
 * sides of its cash leg (26 Dec 2026).
 */
export const ledgerDate = (day: string): Date => new Date(`${day}T00:00:00.000Z`);

/** The ledger day of a row or of a {@link ledgerDate}: the other direction of the same rule. */
export const ledgerDayOf = (date: Date | string): string =>
  typeof date === 'string' ? date.slice(0, 10) : date.toISOString().slice(0, 10);
