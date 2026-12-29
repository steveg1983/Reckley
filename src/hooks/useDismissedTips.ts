import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { preferences } from '../services/preferencesService';
import {
  DISMISSED_TIPS_KEY,
  forgetDeviceDismissals,
  parseDismissedTips,
  readDeviceDismissals,
  writeDeviceDismissal,
} from '../utils/pageTips';

const readAccountList = (): string | null => preferences.getItem(DISMISSED_TIPS_KEY);

interface DismissedTips {
  dismissed: readonly string[];
  dismiss: (id: string) => void;
  /** Show every tip again. Answers how many had been hidden. */
  showAll: () => number;
}

/**
 * The page tips a person has dismissed, the same on every device.
 *
 * A browser's own dismissals are ADDED to the account's, and go from the
 * browser only once the account is known to have been saved. Until the
 * account's settings have been read (still loading, offline, signed out) a
 * dismissal is kept in the browser: written to the settings then, the one new
 * id would replace the whole list the account already has.
 */
export function useDismissedTips(): DismissedTips {
  const accountRaw = useSyncExternalStore(preferences.subscribe, readAccountList, readAccountList);
  const accountRead = useSyncExternalStore(preferences.subscribe, preferences.hasLoaded, preferences.hasLoaded);
  const [onDevice, setOnDevice] = useState<string[]>(readDeviceDismissals);

  const dismissed = useMemo(
    () => [...new Set([...parseDismissedTips(accountRaw), ...onDevice])],
    [accountRaw, onDevice]
  );

  useEffect(() => {
    if (!accountRead || onDevice.length === 0) return;
    preferences.setItem(DISMISSED_TIPS_KEY, JSON.stringify(dismissed));
    setOnDevice([]);
    void preferences.flush().then((saved) => {
      if (saved) forgetDeviceDismissals(onDevice);
    });
  }, [accountRead, dismissed, onDevice]);

  const dismiss = useCallback((id: string): void => {
    if (accountRead) {
      preferences.setItem(DISMISSED_TIPS_KEY, JSON.stringify([...new Set([...dismissed, id])]));
      return;
    }
    writeDeviceDismissal(id);
    setOnDevice((ids) => [...ids, id]);
  }, [accountRead, dismissed]);

  const showAll = useCallback((): number => {
    // Read again, not `onDevice`: another tip on this page may have added one.
    const kept = readDeviceDismissals();
    const hidden = new Set([...dismissed, ...kept]).size;
    forgetDeviceDismissals(kept);
    setOnDevice([]);
    preferences.removeItem(DISMISSED_TIPS_KEY);
    return hidden;
  }, [dismissed]);

  return { dismissed, dismiss, showAll };
}
