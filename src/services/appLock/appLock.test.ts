import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { appLockStatus, listenForLockSignOut, tellAppLockSignedIn, turnAppLockOn } from './appLock';

/** The plugin is faked as Capacitor's Proxy is: a bare hand-over to a promise never settles. */
const phone = vi.hoisted(() => ({
  calls: [] as string[],
  passes: true,
  method: 'face' as string | null,
  heard: null as null | (() => void)
}));

vi.mock('@capacitor/core', () => ({
  registerPlugin: () => {
    const methods: Record<string, (argument: unknown, heard?: () => void) => Promise<unknown>> = {
      status: async () => ({ enabled: true, method: phone.method }),
      enable: async () => ({ enabled: phone.passes }),
      setSignedIn: async (options) => void phone.calls.push(JSON.stringify(options)),
      addListener: async (_event, heard) => {
        phone.heard = heard ?? null;
        return { remove: async () => void (phone.heard = null) };
      }
    };
    return new Proxy({}, {
      get: (_target, property) =>
        typeof property === 'string' && property in methods ? methods[property] : () => new Promise(() => undefined)
    });
  }
}));

const shellWith = (plugins: string[]): void => {
  Object.defineProperty(window, 'Capacitor', {
    configurable: true,
    value: { isNativePlatform: () => true, isPluginAvailable: (name: string) => plugins.includes(name) }
  });
};

beforeEach(() => {
  phone.calls.length = 0;
  phone.passes = true;
  phone.method = 'face';
  phone.heard = null;
  shellWith(['ReckleyAppLock']);
});
afterEach(() => {
  Reflect.deleteProperty(window, 'Capacitor');
});

describe("the iPhone app's lock", () => {
  it('asks the phone whether it is on, and what it opens with', async () => {
    expect(await appLockStatus()).toEqual({ enabled: true, method: 'face' });
    phone.method = null;
    expect(await appLockStatus()).toEqual({ enabled: true, method: null });
  });

  it('is not on when the check was not passed', async () => {
    phone.passes = false;
    expect(await turnAppLockOn()).toBe(false);
  });

  it('says whether anybody is signed in, and says nothing to a build without the lock', async () => {
    await tellAppLockSignedIn(false);
    expect(phone.calls).toEqual(['{"signedIn":false}']);
    shellWith([]);
    await tellAppLockSignedIn(true);
    expect(phone.calls).toHaveLength(1);
  });

  it('hears Sign out from the cover until it stops listening', async () => {
    const signOut = vi.fn();
    const stop = listenForLockSignOut(signOut);
    await vi.waitFor(() => expect(phone.heard).not.toBeNull());
    phone.heard?.();
    expect(signOut).toHaveBeenCalledOnce();
    stop();
    await vi.waitFor(() => expect(phone.heard).toBeNull());
  });
});
