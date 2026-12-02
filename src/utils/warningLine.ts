/**
 * Is an account past the line its owner asked to be warned at?
 *
 * ONE answer for two places: the Dashboard's "Needs your attention" card
 * (utils/attentionItems.ts) and the phone's low-balance push
 * (api/_lib/low-balance-push.ts). If they disagreed, the phone would buzz
 * about an account the card calls fine, or stay silent about one it flags.
 *
 * ON A CARD THE SAME NUMBER MEANS SPENDING (owner, 16 August). The person
 * types the positive figure they think in ("warn me at £10,000 of spend")
 * and spend is a negative balance, so a card's line is crossed at
 * −threshold. Everywhere else the line is the threshold itself.
 *
 * Pure, and importable by the server: no browser, no app state.
 */

import { isCardAccountTypeValue } from './accountNumberInput.js';

export interface WarningLineAccount {
  type: unknown;
  lowBalanceAlertEnabled?: boolean | null;
  lowBalanceThreshold?: number | null;
}

/**
 * Where the line sits, as a balance in the app's sign, or null when there is
 * no line. Exposed for the Forecast tab, which DRAWS the line (owner, 2 Dec
 * 2026); the test below is written in terms of it so the drawn line and the
 * warning can never disagree about where it is.
 */
export function warningLineLevel(account: WarningLineAccount): number | null {
  if (account.lowBalanceAlertEnabled !== true) return null;
  const threshold = account.lowBalanceThreshold;
  if (threshold === null || threshold === undefined || !Number.isFinite(threshold)) return null;
  return isCardAccountTypeValue(account.type) ? -threshold : threshold;
}

/** True when the warning is switched on and the balance is beyond the line. */
export function isPastWarningLine(account: WarningLineAccount, balance: number): boolean {
  const level = warningLineLevel(account);
  return level !== null && balance < level;
}
