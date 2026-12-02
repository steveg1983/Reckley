import { useCallback, useSyncExternalStore } from 'react';
import { preferences } from '../services/preferencesService';

/**
 * Whether the Calendar's "Due next" and its day marks show expected TRANSFERS
 * between the person's own accounts (owner, 3 Dec 2026: "the user should have
 * the option to either not see them, or see them both. It is a personal
 * preference").
 *
 * OFF BY DEFAULT, as the panel always was: payments and income only. On, a
 * transfer shows BOTH legs, each in its own account and naming the other, so
 * the pair reads as one movement seen from two sides. A preference about how
 * the person reads their money, so it travels with the account
 * (PORTABLE_PREFERENCE_KEYS) and follows the document as it arrives, as
 * "Negatives in red" does.
 */
export const CALENDAR_TRANSFERS_KEY = 'calendarDueNextTransfers';

const read = (): boolean => preferences.getItem(CALENDAR_TRANSFERS_KEY) === 'true';

export function useCalendarShowsTransfers(): [boolean, (show: boolean) => void] {
  const show = useSyncExternalStore(preferences.subscribe, read, read);
  const choose = useCallback((next: boolean) => {
    preferences.setItem(CALENDAR_TRANSFERS_KEY, next ? 'true' : 'false');
  }, []);
  return [show, choose];
}
