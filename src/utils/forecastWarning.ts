// Runs in Vercel's node runtime as well as the browser (api/_lib/forecast-push.ts):
// every relative import here must carry .js, and none may reach the browser's
// services (see src/test/serverlessImportClosure.test.ts).
import { addDays, selectExpectedItems, type ExpectedSourceTransaction, type LabelOrder } from './expectedItems.js';
import { FORECAST_TAB_DAYS, forecastBalance, type ForecastAccount } from './balanceForecast.js';
import { warningLineLevel } from './warningLine.js';
import type { ExpectedPlanItem, ExpectedSay } from '../types/index.js';

/**
 * WILL THIS ACCOUNT'S FORECAST GO PAST ITS WARNING LINE SOON? (owner, 3 Dec
 * 2026). The Dashboard's "Needs your attention" asks this of every open
 * account that has a line.
 *
 * The answer is read off the Forecast tab's own forecast, built the way the
 * tab builds it: the same selector (so skipped occurrences, changed amounts
 * and rows entered from an expected item are obeyed), the same
 * `forecastBalance`, the same ninety days, the same pending total. Only then
 * is the first crossing held to the nearer horizon. Building over thirty days
 * instead would not do: a say is paired with the nearest occurrence that was
 * walked, so a shorter walk can pair one differently, and the Dashboard could
 * then name a day the tab does not show.
 *
 * "Past the line" is `isPastWarningLine`'s strict comparison, the one the
 * low-balance row and the phone's push use: a forecast that lands exactly ON
 * the line is not past it. A crossing on today itself counts (pending items or
 * a late payment can take the line past it before the real balance is); an
 * account whose real balance is past the line already is not this rule's
 * business, and `buildAttentionItems` gives it the low-balance row instead.
 */

/** How far ahead the Dashboard looks for a crossing, today included as day 0. */
export const FORECAST_WARNING_DAYS = 30;

export interface ForecastWarningInput {
  account: ForecastAccount;
  transactions: readonly ExpectedSourceTransaction[];
  /** The confirmed patterns' stored answer keys (confirmedRecurringKeys). */
  confirmedKeys: ReadonlySet<string>;
  handMade: readonly ExpectedPlanItem[];
  says: readonly ExpectedSay[];
  /** The bank's pending total on this account, or null. */
  pendingTotal: number | null;
  /** The user's local day, YYYY-MM-DD. */
  today: string;
  /** How labels are ordered (see ExpectedItemsInput); the crossing does not depend on it. */
  compareLabels: LabelOrder;
}

/**
 * The first day the forecast is past the account's warning line, within
 * FORECAST_WARNING_DAYS of today, or null: no line, nothing expected on the
 * account (the tab's "Nothing to forecast yet"), or no crossing that soon.
 */
export function forecastWarningDay(input: ForecastWarningInput): string | null {
  const { account, today } = input;
  if (warningLineLevel(account) === null) return null;

  const expected = selectExpectedItems({
    transactions: input.transactions,
    confirmedKeys: input.confirmedKeys,
    today,
    until: addDays(today, FORECAST_TAB_DAYS),
    accountId: account.id,
    handMade: input.handMade,
    says: input.says,
    compareLabels: input.compareLabels,
  });
  if (expected.patternCount === 0 && expected.handMadeCount === 0) return null;

  const { firstPastWarning } = forecastBalance({
    account,
    transactions: input.transactions,
    expected: expected.expected,
    pendingTotal: input.pendingTotal,
    today,
    until: addDays(today, FORECAST_TAB_DAYS),
    compareLabels: input.compareLabels,
  });
  if (firstPastWarning === null || firstPastWarning > addDays(today, FORECAST_WARNING_DAYS)) return null;
  return firstPastWarning;
}
