// Runs in Vercel's node runtime as well as the browser (api/_lib/forecast-push.ts):
// every relative import here must carry .js, and none may reach the browser's
// services (see src/test/serverlessImportClosure.test.ts).
import { dayOf } from './dayKey.js';
import { stepRecurringDate, type RecurringCadence } from './recurringDetection.js';
import type { ExpectedRepeat } from '../types/index.js';
import { EXPECTED_REPEATS } from './expectedRepeatValues.js';

export { EXPECTED_REPEATS, isExpectedRepeat, type ExpectedRepeatChoice } from './expectedRepeatValues.js';

/**
 * HOW A HAND-MADE EXPECTED ITEM REPEATS (owner, 2 Dec 2026).
 *
 * One stepping rule everywhere: every date here comes from stepRecurringDate,
 * the rule a confirmed pattern's occurrences come from, so a monthly item made
 * by hand and a monthly direct debit the app found fall on the same days. A
 * monthly item steps by calendar months on its first date's day of the month,
 * clamped to a short month's end; a quarterly one is three of those steps; a
 * yearly one steps by years; the weekly rhythms step by whole days.
 */

/** What the lists say about the rhythm: "monthly", "every 2 weeks", "once". */
export function expectedRepeatLabel(repeats: ExpectedRepeat): string {
  if (repeats === 'none') return 'once';
  const choice = EXPECTED_REPEATS.find(candidate => candidate.value === repeats);
  return (choice?.label ?? '').toLowerCase();
}

/** The repeat as the detection vocabulary the rest of the forecast reads. */
export function expectedRepeatCadence(repeats: ExpectedRepeat): RecurringCadence {
  if (repeats === 'weekly') return 'weekly';
  if (repeats === 'monthly') return 'monthly';
  if (repeats === 'yearly') return 'annual';
  return 'irregular';
}

/** Roughly how many days apart two occurrences are: half of it is how far a say may follow one. */
export function expectedRepeatIntervalDays(repeats: ExpectedRepeat): number {
  switch (repeats) {
    case 'weekly': return 7;
    case 'fortnightly': return 14;
    case 'four-weekly': return 28;
    case 'monthly': return 30;
    case 'quarterly': return 91;
    case 'yearly': return 365;
    default: return 0;
  }
}

const localDate = (day: string): Date => {
  const [year, month, date] = day.split('-').map(Number);
  return new Date(year, month - 1, date);
};

/** The k-th occurrence after the first (k = 0 is the first date itself). */
export function expectedOccurrence(firstDate: string, k: number, repeats: ExpectedRepeat): string {
  if (k === 0 || repeats === 'none') return firstDate;
  const anchor = localDate(firstDate);
  switch (repeats) {
    case 'weekly': return dayOf(stepRecurringDate(anchor, k, 'weekly', 7));
    case 'fortnightly': return dayOf(stepRecurringDate(anchor, k, 'irregular', 14));
    case 'four-weekly': return dayOf(stepRecurringDate(anchor, k, 'irregular', 28));
    case 'monthly': return dayOf(stepRecurringDate(anchor, k, 'monthly', 30));
    case 'quarterly': return dayOf(stepRecurringDate(anchor, 3 * k, 'monthly', 30));
    case 'yearly': return dayOf(stepRecurringDate(anchor, k, 'annual', 365));
    default: return firstDate;
  }
}

/** A guard against an end date centuries away walking forever. */
const MAX_OCCURRENCES = 2000;

/**
 * Every occurrence dated from `from` to `until`, both inclusive, and never
 * after the item's own end date.
 */
export function expectedOccurrencesBetween(
  item: { firstDate: string; repeats: ExpectedRepeat; endsOn: string | null },
  from: string,
  until: string
): string[] {
  const last = item.endsOn !== null && item.endsOn < until ? item.endsOn : until;
  const dates: string[] = [];
  for (let k = 0; k < MAX_OCCURRENCES; k++) {
    const date = expectedOccurrence(item.firstDate, k, item.repeats);
    if (date > last) break;
    if (date >= from) dates.push(date);
    if (item.repeats === 'none') break;
  }
  return dates;
}
