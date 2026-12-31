import { useCallback, useMemo } from 'react';
import { useApp } from '../contexts/AppContextSupabase';
import { useClosedAccounts } from './useClosedAccounts';

/**
 * Account-id → display name, including CLOSED accounts.
 *
 * The app context deliberately carries only open accounts, so any surface
 * that resolved names from it alone showed "Unknown account" for history in
 * closed ones — measured on real data: 43 of the 90 accounts behind the
 * uncategorised backlog were closed, every one with a perfectly good name.
 * Closed accounts read "Name (closed)"; "Unknown account" is reserved for
 * ids that genuinely resolve to nothing.
 */
export function useAccountNames(): (id: string) => string {
  const knownName = useKnownAccountNames();
  return useCallback((id: string) => knownName(id) ?? 'Unknown account', [knownName]);
}

/** The same names, and undefined for an id that resolves to nothing: for a line that would rather say nothing. */
export function useKnownAccountNames(): (id: string) => string | undefined {
  const { accounts } = useApp();
  const closed = useClosedAccounts();

  return useMemo(() => {
    const byId = new Map<string, string>();
    closed.forEach(a => byId.set(a.id, `${a.name} (closed)`));
    // Open accounts win if an id somehow appears in both.
    accounts.forEach(a => byId.set(a.id, a.name));
    return (id: string): string | undefined => byId.get(id);
  }, [accounts, closed]);
}

/**
 * Account-id → the account's own currency, including CLOSED accounts —
 * closed for the same measured reason names need them: history lives there.
 *
 * For the row-level fix the disclosure ruling promoted (22 Aug §3): a $100
 * row printed as £100 is a correct number wearing the wrong symbol, the most
 * directly checkable falsehood in the app. Undefined for an unknown id, so
 * the caller's formatter falls back to the display currency rather than
 * inventing one.
 */
export function useAccountCurrencies(): (id: string) => string | undefined {
  const { accounts } = useApp();
  const closed = useClosedAccounts();

  return useMemo(() => {
    const byId = new Map<string, string>();
    closed.forEach(a => byId.set(a.id, a.currency));
    accounts.forEach(a => byId.set(a.id, a.currency));
    return (id: string): string | undefined => byId.get(id);
  }, [accounts, closed]);
}
