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
