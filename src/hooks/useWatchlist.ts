import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { preferences } from '../services/preferencesService';
import { createScopedLogger } from '../loggers/scopedLogger';
import {
  mergeWatchlists,
  parseWatchlist,
  WATCHLIST_KEY,
  type WatchedItem,
} from '../utils/watchlistPositions';

const logger = createScopedLogger('Watchlist');

/** Where the list lived until 27 December 2026: this browser, and nowhere else. */
export const DEVICE_WATCHLIST_KEY = 'stock-watchlist';

const readAccountList = (): string | null => preferences.getItem(WATCHLIST_KEY);

function readDeviceList(): string | null {
  try {
    return window.localStorage.getItem(DEVICE_WATCHLIST_KEY);
  } catch (error) {
    logger.warn('This browser would not let its watchlist be read', error);
    return null;
  }
}

function writeDeviceList(value: string | null): void {
  try {
    if (value === null) window.localStorage.removeItem(DEVICE_WATCHLIST_KEY);
    else window.localStorage.setItem(DEVICE_WATCHLIST_KEY, value);
  } catch (error) {
    logger.warn('This browser would not let its watchlist be written', error);
  }
}

/**
 * The watchlist, kept with the account so it is the same on every device.
 *
 * A browser that still holds a list of its own has it ADDED to the account's:
 * two machines may each have had one, and neither may lose it. The browser's
 * copy goes only once the account is known to have been saved, because on the
 * next load the account's document wins.
 *
 * Until the account's settings have been read (still loading, offline, signed
 * out) a change is written to the browser's copy, which is added in as soon as
 * they have been. Writing it to the settings then would lose it. A share taken
 * off in that time can come back; one that was added cannot be lost.
 */
export function useWatchlist(): [WatchedItem[], (items: WatchedItem[]) => void] {
  const accountRaw = useSyncExternalStore(preferences.subscribe, readAccountList, readAccountList);
  const accountRead = useSyncExternalStore(preferences.subscribe, preferences.hasLoaded, preferences.hasLoaded);
  const [deviceRaw, setDeviceRaw] = useState<string | null>(readDeviceList);

  /** What a change made before the account was read left on screen. */
  const [unsent, setUnsent] = useState<WatchedItem[] | null>(null);

  const merged = useMemo(
    () => mergeWatchlists(parseWatchlist(accountRaw), parseWatchlist(deviceRaw)),
    [accountRaw, deviceRaw]
  );
  const items = !accountRead && unsent !== null ? unsent : merged;

  const saveToAccount = useCallback((next: WatchedItem[]): void => {
    preferences.setItem(WATCHLIST_KEY, JSON.stringify(next));
    setDeviceRaw(null);
    if (readDeviceList() === null) return;
    void preferences.flush().then((saved) => {
      if (saved) writeDeviceList(null);
    });
  }, []);

  useEffect(() => {
    if (accountRead && deviceRaw !== null) saveToAccount(merged);
  }, [accountRead, deviceRaw, merged, saveToAccount]);

  const save = useCallback((next: WatchedItem[]): void => {
    if (accountRead) {
      saveToAccount(next);
      return;
    }
    const raw = JSON.stringify(next);
    writeDeviceList(raw);
    setDeviceRaw(raw);
    setUnsent(next);
  }, [accountRead, saveToAccount]);

  return [items, save];
}
