import { useCallback, useEffect, useSyncExternalStore } from 'react';
import { preferences } from '../services/preferencesService';
import { createScopedLogger } from '../loggers/scopedLogger';
import type { OnOff, ViewChoice } from '../utils/viewChoices';

const logger = createScopedLogger('ViewChoice');

const oneOf = <T extends string>(values: readonly T[], value: unknown): T | null =>
  values.find((known) => known === String(value)) ?? null;

function readDeviceCopy(deviceKey: string | null): string | null {
  if (deviceKey === null) return null;
  try {
    return window.localStorage.getItem(deviceKey);
  } catch {
    // Storage refused. Nothing was kept here, so the default will do.
    return null;
  }
}

/** What this browser was left with. Null for nothing, or nothing usable. */
function readDeviceChoice<T extends string>(choice: ViewChoice<T>): T | null {
  const raw = readDeviceCopy(choice.deviceKey);
  if (raw === null) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    return oneOf(choice.values, parsed);
  } catch {
    // Not something this app wrote.
    return null;
  }
}

function forgetDeviceChoice(deviceKey: string): void {
  try {
    window.localStorage.removeItem(deviceKey);
  } catch (error) {
    logger.warn('This browser would not let an old view choice be removed', error);
  }
}

function readChoice<T extends string>(choice: ViewChoice<T>): T {
  const kept = preferences.getItem(choice.key);
  return (kept === null ? null : oneOf(choice.values, kept))
    ?? readDeviceChoice(choice)
    ?? choice.fallback;
}

/**
 * One way a page is arranged, the same on every device.
 *
 * The account's answer wins. Where it has none, the choice this browser was
 * left with is shown, and given to the account once the account's settings have
 * been read. The browser's copy goes only when that is known to have been
 * saved. A copy that says the default is dropped instead: given to the account
 * it would count as an answer and beat a real choice made on another device.
 */
export function useViewChoice<T extends string>(choice: ViewChoice<T>): [T, (next: T) => void] {
  const read = useCallback(() => readChoice(choice), [choice]);
  const value = useSyncExternalStore(preferences.subscribe, read, read);
  const accountRead = useSyncExternalStore(preferences.subscribe, preferences.hasLoaded, preferences.hasLoaded);

  useEffect(() => {
    const { deviceKey } = choice;
    if (!accountRead || deviceKey === null || readDeviceCopy(deviceKey) === null) return;
    const left = readDeviceChoice(choice);
    if (left !== null && left !== choice.fallback && preferences.getItem(choice.key) === null) {
      preferences.setItem(choice.key, left);
    }
    void preferences.flush().then((saved) => {
      if (saved) forgetDeviceChoice(deviceKey);
    });
  }, [accountRead, choice]);

  const choose = useCallback((next: T): void => {
    preferences.setItem(choice.key, next);
  }, [choice]);

  return [value, choose];
}

/** The same, for a choice that is on or off. */
export function useViewSwitch(choice: ViewChoice<OnOff>): [boolean, (on: boolean) => void] {
  const [value, choose] = useViewChoice(choice);
  const set = useCallback((on: boolean): void => choose(on ? 'true' : 'false'), [choose]);
  return [value === 'true', set];
}
