import { useEffect, useState } from 'react';
import { RefreshCwIcon } from '../icons';
import { securityService } from '../../services/securityService';
import type { SecuritySettings } from '../../services/securityService';
import { SESSION_ENDS_ON_LEAVE, SESSION_LOCKS_ON_LEAVE, SESSION_TIMEOUT_CHANGED_EVENT } from '../../hooks/useSessionTimeout';
import { appLockAvailable, appLockStatus, turnAppLockOff, turnAppLockOn } from '../../services/appLock/appLock';
import type { UnlockMethod } from '../../services/appLock/appLock';

/**
 * When a session ends, or, in an iPhone build that can, when the app locks.
 *
 * A panel of `@service`, like `SignOutPanel`: `SessionGuard` is what acts on
 * this choice, and a desktop window has none and nobody signed in. The box was
 * drawn there all the same and did nothing (1 Jan 2027).
 */

const UNLOCKS_WITH: Record<UnlockMethod, string> = {
  face: 'Face ID',
  fingerprint: 'your fingerprint',
  passcode: "your phone's passcode"
};

export default function SessionTimeoutPanel(): React.JSX.Element {
  const [settings, setSettings] = useState<SecuritySettings>(securityService.getSecuritySettings());

  // The iPhone app's own lock: null where there is none, or until it has answered.
  const [lock, setLock] = useState<{ enabled: boolean; method: UnlockMethod | null } | null>(null);
  const [lockNotice, setLockNotice] = useState<string | null>(null);
  const [isChanging, setIsChanging] = useState(false);

  useEffect(() => {
    if (!appLockAvailable()) return;
    let stale = false;
    appLockStatus()
      .then((status) => {
        if (!stale) setLock(status);
      })
      .catch(() => {
        if (!stale) setLockNotice('This phone did not say whether the lock is on. Close Reckley and open it again.');
      });
    return () => {
      stale = true;
    };
  }, []);

  // The phone's answer, never this browser's copy of it. A lock that is off
  // under a stored "lock" is a session that never ends, and is said to be.
  const chosen = lock?.enabled
    ? SESSION_LOCKS_ON_LEAVE
    : settings.sessionTimeout === SESSION_LOCKS_ON_LEAVE
      ? 0
      : settings.sessionTimeout;

  /** The phone first: the choice is only saved once the lock is as it says. */
  const handleSessionTimeoutChange = async (timeout: number): Promise<void> => {
    setLockNotice(null);
    setIsChanging(true);
    try {
      if (lock && timeout === SESSION_LOCKS_ON_LEAVE) {
        if (!(await turnAppLockOn())) {
          setLockNotice('The lock was not turned on, because the check was not completed.');
          return;
        }
        setLock({ ...lock, enabled: true });
      } else if (lock?.enabled) {
        await turnAppLockOff();
        setLock({ ...lock, enabled: false });
      }
    } catch {
      setLockNotice('This phone could not change the lock, so nothing was changed.');
      return;
    } finally {
      setIsChanging(false);
    }
    securityService.updateSecuritySettings({ sessionTimeout: timeout });
    setSettings({ ...settings, sessionTimeout: timeout });
    // Takes effect now, not at the next launch.
    window.dispatchEvent(new Event(SESSION_TIMEOUT_CHANGED_EVENT));
  };

  return (
    <div className="bg-white dark:bg-gray-800 rounded-lg shadow-sm p-6">
      <h3 className="text-card font-semibold text-gray-900 dark:text-white flex items-center gap-2 mb-4">
        <RefreshCwIcon size={20} className="text-orange-600 dark:text-orange-400" />
        Session Timeout
      </h3>
      <div className="space-y-3">
        <p className="text-sm text-gray-600 dark:text-gray-400">
          {lock ? 'What Reckley does when you stop using it or leave it' : 'Automatically log out after a period of inactivity'}
        </p>
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:gap-4">
          <label className="text-sm font-medium text-gray-700 dark:text-gray-300">
            Timeout after:
          </label>
          <select
            aria-label="Session timeout"
            value={chosen}
            disabled={isChanging}
            onChange={(e) => void handleSessionTimeoutChange(Number(e.target.value))}
            className="w-full sm:w-auto px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-white"
          >
            {/* 0 is NEVER, and the hook does nothing at all when it is
                set — no listeners, no interval. A "never" that quietly
                kept measuring would be the same lie in the other
                direction. */}
            {/* The strictest, owner's ask 19 Nov 2026: signed out
                whenever the app is left or closed, for somebody who
                signs back in with a passkey in a glance. */}
            <option value={SESSION_ENDS_ON_LEAVE}>When I leave the app</option>
            {/* Kept in the list when it is on, whatever the phone can
                do now, so the box never shows a choice it does not have. */}
            {lock && (lock.method !== null || lock.enabled) && (
              <option value={SESSION_LOCKS_ON_LEAVE}>Lock when I leave the app</option>
            )}
            <option value={0}>Never</option>
            <option value={5}>5 minutes</option>
            <option value={15}>15 minutes</option>
            <option value={30}>30 minutes</option>
            <option value={60}>1 hour</option>
            <option value={120}>2 hours</option>
          </select>
        </div>
        {lock?.enabled && (
          <p className="text-sm text-gray-600 dark:text-gray-400">
            You stay signed in on this phone, and Reckley opens with {lock.method ? UNLOCKS_WITH[lock.method] : "your phone's passcode"}.
            Coming back within 30 seconds does not ask again. Anyone who can unlock this phone can open Reckley on it.
          </p>
        )}
        {lock && !lock.enabled && lock.method === null && (
          <p className="text-sm text-gray-600 dark:text-gray-400">
            Set a passcode on this phone to be able to lock Reckley when you leave it.
          </p>
        )}
        {lockNotice && (
          <p role="alert" className="text-sm text-expense dark:text-red-400">{lockNotice}</p>
        )}
      </div>
    </div>
  );
}
