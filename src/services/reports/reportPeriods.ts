import { differenceInCalendarDays, subDays, subMonths } from 'date-fns';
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
