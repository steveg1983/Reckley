import { addDays, addMonths, differenceInCalendarDays, differenceInCalendarMonths, min, parseISO, startOfDay, startOfMonth, subDays, subMonths } from 'date-fns';
import type { Budget, CustomReport } from '../../types';
import { dayOf } from '../../utils/dayKey';
import { toDecimal, type DecimalInstance } from '../../utils/decimal';

/** The two questions a custom report asks about its period. */

export type ReportRangeType = CustomReport['filters']['dateRange'];

interface DateRange {
  startDate: Date;
  endDate: Date;
}

export interface ComparisonRanges {
  current: DateRange;
  previous: DateRange;
}

const MONTHS_IN: Record<Exclude<ReportRangeType, 'custom'>, number> = { month: 1, quarter: 3, year: 12 };

/**
 * The period before, LIKE FOR LIKE: a year that has reached 3 January is set
 * beside 1 to 3 January last year, not beside the whole of it. A range chosen
 * by hand is set beside the same number of days just before it.
 */
export function comparisonRanges(rangeType: ReportRangeType, range: DateRange, now: Date): ComparisonRanges {
  const { startDate } = range;
  const unfinished = dayOf(now) >= dayOf(startDate) && dayOf(now) < dayOf(range.endDate);
  const endDate = unfinished ? now : range.endDate;
  const dayBefore = subDays(startDate, 1);
  const current = { startDate, endDate };

  if (rangeType === 'custom') {
    const days = differenceInCalendarDays(endDate, startDate);
    return { current, previous: { startDate: subDays(dayBefore, days), endDate: dayBefore } };
  }
  const months = MONTHS_IN[rangeType];
  return {
    current,
    previous: {
      startDate: subMonths(startDate, months),
      endDate: unfinished ? subMonths(endDate, months) : dayBefore
    }
  };
}

/**
 * Whether a chart over this period is drawn by day. By month, a period that has
 * reached only one or two of them is one or two dots.
 */
export function chartsByDay(range: DateRange, now: Date): boolean {
  return differenceInCalendarMonths(min([range.endDate, now]), range.startDate) < 2;
}

/**
 * Every day or month a chart draws, in order: those with nothing in them too,
 * or the two either side of a quiet month read as neighbours. It ends today
 * while the period is still running, and is empty when there is nothing to draw.
 */
export function chartBuckets(found: readonly string[], range: DateRange, byDay: boolean, now: Date): string[] {
  if (found.length === 0) return [];
  const sorted = [...found].sort();
  const reached = dayOf(min([range.endDate, now]));
  const last = [reached, sorted[sorted.length - 1]].sort()[1].slice(0, byDay ? 10 : 7);
  const buckets: string[] = [];
  let day = byDay ? startOfDay(range.startDate) : startOfMonth(parseISO(`${sorted[0]}-01`));
  for (;;) {
    const bucket = dayOf(day).slice(0, byDay ? 10 : 7);
    if (bucket > last) return buckets;
    buckets.push(bucket);
    day = byDay ? addDays(day, 1) : addMonths(day, 1);
  }
}

function monthsOf(budget: Pick<Budget, 'period' | 'repeatCount' | 'repeatUnit'>): number | null {
  switch (budget.period) {
    case 'monthly':
      return 1;
    case 'quarterly':
      return 3;
    case 'yearly':
      return 12;
    case 'every':
      return budget.repeatUnit === 'month' && budget.repeatCount ? budget.repeatCount : null;
    default:
      return null;
  }
}

/**
 * A budget's share of a month, quarter or year: a yearly budget is a twelfth
 * of itself in a month's report. Null where no honest share exists: a range
 * chosen by hand, or a budget that does not run in months.
 */
export function budgetForRange(
  budget: Pick<Budget, 'amount' | 'period' | 'repeatCount' | 'repeatUnit'>,
  rangeType: ReportRangeType
): DecimalInstance | null {
  const months = monthsOf(budget);
  if (rangeType === 'custom' || months === null) return null;
  return toDecimal(budget.amount).times(MONTHS_IN[rangeType]).dividedBy(months).toDecimalPlaces(2);
}

/** Whether the budget runs on any day of the range. */
export function runsWithin(budget: Pick<Budget, 'startDate' | 'endDate'>, range: DateRange): boolean {
  return (!budget.startDate || dayOf(budget.startDate) <= dayOf(range.endDate)) &&
    (!budget.endDate || dayOf(budget.endDate) >= dayOf(range.startDate));
}
