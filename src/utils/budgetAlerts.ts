/**
 * WHEN A BUDGET IS WORTH A WARNING, and which budgets a person has silenced.
 *
 * One rule for all three places that warn: the bell, the panel on the Budget
 * page and the phone (`api/_lib/budget-push`). Until 28 December 2026 the panel
 * had thresholds, a mute list and a sum of its own, kept in one browser, and it
 * disagreed with the card above it.
 *
 * Runs in the API too, so nothing here reads storage or a locale.
 */

import type { BudgetMeasure, BudgetView } from './budgetView.js';

/**
 * WHICH STRETCH THE WARNINGS ARE ABOUT (owner, 30 Dec 2026: "maybe we have a
 * setting … as to what period the budget notifications relate to"). Kept apart
 * from how the Budget page reads a long budget, so a person can look at the year
 * and be warned about the month. Unset, the warnings follow the page.
 */
export const BUDGET_ALERT_VIEW_KEY = 'budgetAlertView';

/** The stored choice, or null for "the same as the Budget page". */
export function parseBudgetAlertView(raw: unknown): BudgetView | null {
  return raw === 'period' || raw === 'toDate' || raw === 'month' ? raw : null;
}

/** What the days of a whole period are called, when they have a name. */
function periodWord(start: Date, end: Date): string | null {
  const next = new Date(end.getFullYear(), end.getMonth(), end.getDate() + 1);
  if (Date.UTC(next.getFullYear(), next.getMonth(), next.getDate())
    - Date.UTC(start.getFullYear(), start.getMonth(), start.getDate()) === 7 * 86_400_000) return 'week';
  if (next.getDate() !== start.getDate()) return null;
  const months = (next.getFullYear() - start.getFullYear()) * 12 + next.getMonth() - start.getMonth();
  if (months === 1) return 'month';
  if (months === 3) return 'quarter';
  // A year that is not the calendar's is the budget's own.
  if (months === 12) return start.getMonth() === 0 && start.getDate() === 1 ? 'year' : 'budget year';
  return null;
}

/** "this month", "so far this budget year": the days a warning is about, to end its sentence with. */
export function alertPeriodWords(
  measure: Pick<BudgetMeasure, 'view' | 'start' | 'end'>,
  window: { start: Date; end: Date }
): string {
  if (measure.view === 'month') return 'this month';
  const whole = `this ${periodWord(window.start, window.end) ?? 'budget period'}`;
  return measure.view === 'toDate' ? `so far ${whole}` : whole;
}

/** 'near' from the person's threshold, 'over' from 100%. */
export type BudgetBand = 'near' | 'over';

/** Which band a measured budget is in, or null below the threshold. */
export function bandOf(percentage: number, threshold: number): BudgetBand | null {
  if (percentage >= 100) return 'over';
  if (percentage >= threshold) return 'near';
  return null;
}

/** The ids of the budgets a person wants no warnings about. Travels with the account. */
export const MUTED_BUDGETS_KEY = 'mutedBudgetAlerts';

/** A stored list, or none: a preference is a string someone else wrote. */
export function parseMutedBudgets(raw: string | null | undefined): string[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === 'string') : [];
  } catch {
    return [];
  }
}
