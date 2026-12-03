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
