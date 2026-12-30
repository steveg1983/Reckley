import { useCallback, useState } from 'react';
import { preferences } from '../services/preferencesService';
import { BUDGET_ALERT_VIEW_KEY, parseBudgetAlertView } from '../utils/budgetAlerts';
import type { BudgetView } from '../utils/budgetView';

/**
 * Which stretch of a budget the warnings are about, or null for "the same as the
 * Budget page". The single reader and writer of the setting; the phone's alerts
 * read the same key on the server.
 */
export function useBudgetAlertView(): [BudgetView | null, (view: BudgetView | null) => void] {
  const [view, setView] = useState<BudgetView | null>(() => parseBudgetAlertView(preferences.getItem(BUDGET_ALERT_VIEW_KEY)));
  const choose = useCallback((next: BudgetView | null) => {
    if (next === null) preferences.removeItem(BUDGET_ALERT_VIEW_KEY);
    else preferences.setItem(BUDGET_ALERT_VIEW_KEY, next);
    setView(next);
  }, []);
  return [view, choose];
}
