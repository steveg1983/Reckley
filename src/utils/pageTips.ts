/**
 * Page tips: the small dismissible panels that explain a page in a sentence.
 *
 * Which ones a person has dismissed is kept with their account, so a tip
 * dismissed on a laptop is not shown again on a phone. Until 29 December 2026
 * each browser kept its own, one entry per tip. `hooks/useDismissedTips` moves
 * those across.
 */

/** The account setting: a JSON list of the dismissed tips' ids. */
export const DISMISSED_TIPS_KEY = 'pageTips.dismissed.v1';

/** A browser's own dismissals, each stored as `<prefix><tip id>` = 'true'. */
export const PAGE_TIP_KEY_PREFIX = 'pageTipDismissed_';

/** The browser's storage key for one tip. */
export function pageTipStorageKey(id: string): string {
  return `${PAGE_TIP_KEY_PREFIX}${id}`;
}

/** The ids in the account's list. Anything this app did not write is none. */
export function parseDismissedTips(raw: string | null): string[] {
  if (raw === null) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === 'string') : [];
  } catch {
    return [];
  }
}

/** The tips this browser was told to hide. None where storage is refused. */
export function readDeviceDismissals(): string[] {
  try {
    return Array.from({ length: localStorage.length }, (_, index) => localStorage.key(index))
      .filter((key): key is string => key !== null && key.startsWith(PAGE_TIP_KEY_PREFIX))
      .map((key) => key.slice(PAGE_TIP_KEY_PREFIX.length));
  } catch {
    return [];
  }
}

export function writeDeviceDismissal(id: string): void {
  try {
    localStorage.setItem(pageTipStorageKey(id), 'true');
  } catch {
    // Storage refused. The tip stays hidden for this visit.
  }
}

export function forgetDeviceDismissals(ids: readonly string[]): void {
  try {
    ids.forEach((id) => localStorage.removeItem(pageTipStorageKey(id)));
  } catch {
    // Storage refused, so there was nothing kept to forget.
  }
}
