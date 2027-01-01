import { createScopedLogger } from '../../loggers/scopedLogger';
import { shellCarries } from '../push/nativeShell';

/**
 * "LOCK WHEN I LEAVE THE APP": the page's side of the iPhone app's lock.
 *
 * The lock is the app's own (`apps/mobile/ios/App/App/ReckleyAppLock.swift`):
 * it covers the screen and asks for Face ID, a fingerprint or the passcode
 * while this page is still loading underneath. The page turns it on and off,
 * says whether anybody is signed in, and does the signing out when "Sign out"
 * is pressed on the cover.
 *
 * A build without the plugin has no lock, and is never offered one. The phone
 * is asked whether the lock is on: the setting kept here could be wrong, and
 * this is a statement about safety.
 */

const logger = createScopedLogger('appLock');

/** The plugin's name on the native side. Changing it strands every installed build. */
export const APP_LOCK_PLUGIN_NAME = 'ReckleyAppLock';

/** What the phone unlocks with. Null is a phone with no passcode, which cannot lock anything. */
export type UnlockMethod = 'face' | 'fingerprint' | 'passcode';

interface ReckleyAppLockPlugin {
  status(): Promise<{ enabled?: unknown; method?: unknown }>;
  enable(): Promise<{ enabled?: unknown }>;
  disable(): Promise<void>;
  setSignedIn(options: { signedIn: boolean }): Promise<void>;
  addListener(event: 'signOutRequested', heard: () => void): Promise<{ remove: () => Promise<void> }>;
}

export function appLockAvailable(): boolean {
  return shellCarries(APP_LOCK_PLUGIN_NAME);
}

/** The plugin, BOXED: a promise that resolves to a bare one never settles (services/widget/widgetBridge). */
const loadPlugin = async (): Promise<{ plugin: ReckleyAppLockPlugin }> => {
  const { registerPlugin } = await import('@capacitor/core');
  return { plugin: registerPlugin<ReckleyAppLockPlugin>(APP_LOCK_PLUGIN_NAME) };
};

const isMethod = (value: unknown): value is UnlockMethod =>
  value === 'face' || value === 'fingerprint' || value === 'passcode';

/** Throws when the phone cannot be asked: "off" must not be said of a lock that may be on. */
export async function appLockStatus(): Promise<{ enabled: boolean; method: UnlockMethod | null }> {
  const { plugin } = await loadPlugin();
  const answer = await plugin.status();
  return { enabled: answer.enabled === true, method: isMethod(answer.method) ? answer.method : null };
}

/** Asks for Face ID, a fingerprint or the passcode first. False when that was not passed. */
export async function turnAppLockOn(): Promise<boolean> {
  const { plugin } = await loadPlugin();
  return (await plugin.enable()).enabled === true;
}

export async function turnAppLockOff(): Promise<void> {
  const { plugin } = await loadPlugin();
  await plugin.disable();
}

/** Nobody signed in is nothing to lock. Never throws: there is no one to tell. */
export async function tellAppLockSignedIn(signedIn: boolean): Promise<void> {
  if (!appLockAvailable()) return;
  try {
    const { plugin } = await loadPlugin();
    await plugin.setSignedIn({ signedIn });
  } catch (error) {
    logger.warn('Could not tell the lock whether anybody is signed in', error);
  }
}

/** "Sign out" pressed on the cover. Returns the way to stop listening. */
export function listenForLockSignOut(onSignOut: () => void): () => void {
  if (!appLockAvailable()) return () => undefined;
  let stopped = false;
  let remove: (() => Promise<void>) | null = null;
  void loadPlugin()
    .then(({ plugin }) => plugin.addListener('signOutRequested', onSignOut))
    .then((handle) => {
      if (stopped) void handle.remove();
      else remove = () => handle.remove();
    })
    .catch((error: unknown) => logger.warn('Could not listen to the lock', error));
  return () => {
    stopped = true;
    if (remove) void remove();
  };
}
