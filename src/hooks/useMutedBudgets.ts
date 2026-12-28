import { useCallback, useMemo, useSyncExternalStore } from 'react';
import { preferences } from '../services/preferencesService';
import { MUTED_BUDGETS_KEY, parseMutedBudgets } from '../utils/budgetAlerts';

const readStored = (): string | null => preferences.getItem(MUTED_BUDGETS_KEY);

/** The budgets with no warnings, and the way to silence one or let it speak again. */
export function useMutedBudgets(): [ReadonlySet<string>, (budgetId: string, muted: boolean) => void] {
  const stored = useSyncExternalStore(preferences.subscribe, readStored, readStored);
  const muted = useMemo(() => new Set(parseMutedBudgets(stored)), [stored]);
  const setMuted = useCallback((budgetId: string, mute: boolean): void => {
    const others = parseMutedBudgets(readStored()).filter(id => id !== budgetId);
    preferences.setItem(MUTED_BUDGETS_KEY, JSON.stringify(mute ? [...others, budgetId] : others));
  }, []);
  return [muted, setMuted];
}
