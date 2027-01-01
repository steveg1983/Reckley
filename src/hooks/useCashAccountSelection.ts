import { useCallback, useMemo, useState } from 'react';
import { preferences } from '../services/preferencesService';
import { isCashAccount } from '../utils/cashflow';
import type { Account } from '../types';
import type { ReportAccountSelection } from './useReportAccountSelection';

/**
 * Which accounts the Cashflow report is about: the cash accounts
 * (utils/cashflow), less what the person took out, plus what they put in.
 *
 * Only those two differences are kept, never the whole list, so a current
 * account opened next month is in the report without being asked for. It is
 * not the other reports' filter: theirs answers a different question, and one
 * shared choice would put a loan in the cash or take the cash out of spending.
 */
const ALSO_KEY = 'reportsCashflowAlso';
const NOT_KEY = 'reportsCashflowNot';

const readIds = (key: string): ReadonlySet<string> => {
  const stored = preferences.getItem(key);
  if (stored === null) return new Set();
  try {
    const parsed: unknown = JSON.parse(stored);
    return new Set(Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === 'string') : []);
  } catch {
    // Unreadable is the same as never chosen: the usual accounts.
    return new Set();
  }
};

const writeIds = (key: string, ids: ReadonlySet<string>): void => {
  if (ids.size === 0) preferences.removeItem(key);
  else preferences.setItem(key, JSON.stringify([...ids]));
};

export function useCashAccountSelection(accounts: readonly Account[]): ReportAccountSelection & {
  isUsual: boolean;
  backToUsual: () => void;
} {
  const [also, setAlso] = useState(() => readIds(ALSO_KEY));
  const [not, setNot] = useState(() => readIds(NOT_KEY));

  const selectedIds = useMemo(
    () => new Set(accounts.filter(a => (isCashAccount(a) ? !not.has(a.id) : also.has(a.id))).map(a => a.id)),
    [accounts, also, not]
  );

  const replace = useCallback((ids: ReadonlySet<string>): void => {
    const added = new Set(accounts.filter(a => !isCashAccount(a) && ids.has(a.id)).map(a => a.id));
    const removed = new Set(accounts.filter(a => isCashAccount(a) && !ids.has(a.id)).map(a => a.id));
    setAlso(added);
    setNot(removed);
    writeIds(ALSO_KEY, added);
    writeIds(NOT_KEY, removed);
  }, [accounts]);

  const toggle = useCallback((id: string): void => {
    const next = new Set(selectedIds);
    if (!next.delete(id)) next.add(id);
    replace(next);
  }, [selectedIds, replace]);

  return {
    scope: selectedIds,
    isAll: false,
    selectedIds,
    isSelected: id => selectedIds.has(id),
    toggle,
    selectAll: () => replace(new Set(accounts.map(a => a.id))),
    deselectAll: () => replace(new Set()),
    replace,
    isUsual: accounts.every(a => selectedIds.has(a.id) === isCashAccount(a)),
    backToUsual: () => replace(new Set(accounts.filter(isCashAccount).map(a => a.id))),
  };
}
