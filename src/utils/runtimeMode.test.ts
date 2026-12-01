import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  __endDemoSession,
  DEMO_APP_ADDRESS,
  DEMO_ENTRY_PATH,
  isAuthBypassRuntimeAllowed,
  isDemoModeRuntimeAllowed,
  isDemoSession,
  usesMemoryLedger,
  persistRuntimeControlSanitizationSignal,
  isRuntimeBypassAllowed,
  sanitizeRuntimeControlSearch,
  sanitizeRuntimeControlSearchWithDetails,
  sanitizeRuntimeControlStorageWithDetails,
  sanitizeRuntimeControlStorage,
  preserveRuntimeControlParams
} from './runtimeMode';

describe('runtimeMode guards', () => {
  it('enables bypasses for development runtime', () => {
    const env = { MODE: 'development', DEV: true, PROD: false };
    expect(isRuntimeBypassAllowed(env)).toBe(true);
    expect(isDemoModeRuntimeAllowed(env)).toBe(true);
    expect(isAuthBypassRuntimeAllowed(env)).toBe(true);
  });

  it('enables bypasses for test runtime', () => {
    const env = { MODE: 'test', DEV: false, PROD: false };
    expect(isRuntimeBypassAllowed(env)).toBe(true);
  });

  it('disables the auth bypass for production runtime, and leaves the demo open', () => {
    // The two used to be one switch. The demo is public now (it is the
    // signed-out app over a ledger in memory); the test-mode bypass sends a
    // fixed bearer token and stays shut.
    const env = { MODE: 'production', DEV: false, PROD: true };
    expect(isRuntimeBypassAllowed(env)).toBe(false);
    expect(isAuthBypassRuntimeAllowed(env)).toBe(false);
    expect(isDemoModeRuntimeAllowed(env)).toBe(true);
  });
});

describe('the demo session, begun by the address', () => {
  afterEach(() => {
    __endDemoSession();
    window.history.replaceState({}, '', '/');
  });

  const production = { MODE: 'production', DEV: false, PROD: true };
  const development = { MODE: 'development', DEV: true, PROD: false };
  const at = (address: string): void => { window.history.replaceState({}, '', address); };

  it('begins at an address saying demo=true, and at no other', () => {
    at('/dashboard');
    expect(isDemoSession()).toBe(false);
    at('/dashboard?demo=false');
    expect(isDemoSession()).toBe(false);
    at('/dashboard?demo=true');
    expect(isDemoSession()).toBe(true);
  });

  it('stays a demo when the address stops saying so', () => {
    // The app is full of links that build an address of their own. One of
    // them must not be able to end the demo and drop its ledger.
    at('/dashboard?demo=true');
    expect(isDemoSession()).toBe(true);
    at('/accounts');
    expect(isDemoSession()).toBe(true);
    expect(usesMemoryLedger(production)).toBe(true);
  });

  it('ends with the page', () => {
    at('/dashboard?demo=true');
    expect(isDemoSession()).toBe(true);
    at('/');
    __endDemoSession();
    expect(isDemoSession()).toBe(false);
  });

  it('keeps its ledger in memory, in production as anywhere', () => {
    at('/accounts');
    expect(usesMemoryLedger(production)).toBe(false);
    at('/accounts?demo=true');
    expect(usesMemoryLedger(production)).toBe(true);
    expect(usesMemoryLedger(development)).toBe(true);
  });

  it('leaves the DEV Money preview on disk, because it reloads to read what it wrote', () => {
    at('/dashboard?demo=true&mnyimport=local');
    expect(usesMemoryLedger(development)).toBe(false);
    // A production build has no such preview: the same address is a demo.
    expect(usesMemoryLedger(production)).toBe(true);
    at('/');
  });

  it('hands /demo on to an address that says so', () => {
    expect(DEMO_ENTRY_PATH).toBe('/demo');
    expect(new URLSearchParams(DEMO_APP_ADDRESS.split('?')[1]).get('demo')).toBe('true');
  });
});

describe('sanitizeRuntimeControlSearch', () => {
  it('removes the test-mode param in production, and never the demo', () => {
    const env = { MODE: 'production', DEV: false, PROD: true };

    expect(sanitizeRuntimeControlSearch('?demo=true', env)).toBe('?demo=true');
    expect(sanitizeRuntimeControlSearch('?testMode=true', env)).toBe('');
    expect(sanitizeRuntimeControlSearch('?foo=bar&demo=true&x=1', env)).toBe('?foo=bar&demo=true&x=1');
    expect(sanitizeRuntimeControlSearch('?foo=bar&testMode=true&x=1', env)).toBe('?foo=bar&x=1');
    expect(sanitizeRuntimeControlSearch('?foo=bar&demo=true&testMode=true', env)).toBe('?foo=bar&demo=true');
    expect(sanitizeRuntimeControlSearch('foo=bar&demo=true', env)).toBe('?foo=bar&demo=true');
    expect(sanitizeRuntimeControlSearch('foo=bar&testMode=true', env)).toBe('?foo=bar');
  });

  it('preserves runtime control query params in non-production runtime', () => {
    const env = { MODE: 'development', DEV: true, PROD: false };

    expect(sanitizeRuntimeControlSearch('?demo=true', env)).toBe('?demo=true');
    expect(sanitizeRuntimeControlSearch('?testMode=true', env)).toBe('?testMode=true');
    expect(sanitizeRuntimeControlSearch('?foo=bar&demo=true', env)).toBe('?foo=bar&demo=true');
    expect(sanitizeRuntimeControlSearch('?foo=bar&testMode=true', env)).toBe('?foo=bar&testMode=true');
  });
});

describe('preserveRuntimeControlParams', () => {
  it('carries demo/testMode from the current search into the next params', () => {
    const current = new URLSearchParams('demo=true&account=old');
    expect(preserveRuntimeControlParams(current, { account: 'new' })).toEqual({
      account: 'new',
      demo: 'true'
    });
  });

  it('preserves testMode as well as demo', () => {
    const current = new URLSearchParams('testMode=true');
    expect(preserveRuntimeControlParams(current, { account: 'x' })).toEqual({
      account: 'x',
      testMode: 'true'
    });
  });

  it('keeps the control params when the next params are empty (e.g. going back)', () => {
    const current = new URLSearchParams('account=x&demo=true');
    expect(preserveRuntimeControlParams(current)).toEqual({ demo: 'true' });
  });

  it('adds nothing when no control params are present', () => {
    const current = new URLSearchParams('account=x');
    expect(preserveRuntimeControlParams(current, { account: 'y' })).toEqual({ account: 'y' });
  });

  it('does not mutate the caller-provided next object', () => {
    const current = new URLSearchParams('demo=true');
    const next = { account: 'x' };
    preserveRuntimeControlParams(current, next);
    expect(next).toEqual({ account: 'x' });
  });
});

describe('sanitizeRuntimeControlSearchWithDetails', () => {
  it('returns removed params metadata in production', () => {
    const env = { MODE: 'production', DEV: false, PROD: true };
    const result = sanitizeRuntimeControlSearchWithDetails('?foo=bar&demo=true&testMode=true', env);

    expect(result.sanitizedSearch).toBe('?foo=bar&demo=true');
    expect(result.removedParams).toEqual(['testMode']);
  });

  it('returns empty removed params in non-production runtime', () => {
    const env = { MODE: 'development', DEV: true, PROD: false };
    const result = sanitizeRuntimeControlSearchWithDetails('?foo=bar&demo=true', env);

    expect(result.sanitizedSearch).toBe('?foo=bar&demo=true');
    expect(result.removedParams).toEqual([]);
  });
});

describe('sanitizeRuntimeControlStorage', () => {
  it('removes runtime control storage keys in production runtime', () => {
    const env = { MODE: 'production', DEV: false, PROD: true };
    const store = new Map<string, string>([
      ['isTestMode', 'true'],
      ['demoMode', 'true'],
      ['unrelated', 'keep']
    ]);
    const storage = {
      getItem: (key: string) => store.get(key) ?? null,
      removeItem: (key: string) => {
        store.delete(key);
      }
    };

    const removedAny = sanitizeRuntimeControlStorage(env, storage);

    expect(removedAny).toBe(true);
    expect(store.has('isTestMode')).toBe(false);
    expect(store.has('demoMode')).toBe(false);
    expect(store.get('unrelated')).toBe('keep');
  });

  it('keeps runtime control storage keys in non-production runtime', () => {
    const env = { MODE: 'development', DEV: true, PROD: false };
    const store = new Map<string, string>([
      ['isTestMode', 'true'],
      ['demoMode', 'true']
    ]);
    const storage = {
      getItem: (key: string) => store.get(key) ?? null,
      removeItem: (key: string) => {
        store.delete(key);
      }
    };

    const removedAny = sanitizeRuntimeControlStorage(env, storage);

    expect(removedAny).toBe(false);
    expect(store.get('isTestMode')).toBe('true');
    expect(store.get('demoMode')).toBe('true');
  });

  it('returns false when storage is unavailable', () => {
    const env = { MODE: 'production', DEV: false, PROD: true };
    expect(sanitizeRuntimeControlStorage(env, null)).toBe(false);
    expect(sanitizeRuntimeControlStorage(env, undefined)).toBe(false);
  });
});

describe('sanitizeRuntimeControlStorageWithDetails', () => {
  it('returns removed storage keys in production runtime', () => {
    const env = { MODE: 'production', DEV: false, PROD: true };
    const store = new Map<string, string>([
      ['isTestMode', 'true'],
      ['demoMode', 'true']
    ]);
    const storage = {
      getItem: (key: string) => store.get(key) ?? null,
      removeItem: (key: string) => {
        store.delete(key);
      }
    };

    const result = sanitizeRuntimeControlStorageWithDetails(env, storage);

    expect(result.removedAny).toBe(true);
    expect(result.removedKeys).toEqual(['isTestMode', 'demoMode']);
  });

  it('returns no removals when storage is unavailable', () => {
    const env = { MODE: 'production', DEV: false, PROD: true };
    const result = sanitizeRuntimeControlStorageWithDetails(env, null);

    expect(result.removedAny).toBe(false);
    expect(result.removedKeys).toEqual([]);
  });
});

describe('persistRuntimeControlSanitizationSignal', () => {
  it('writes a signal payload to session storage', () => {
    const setItem = vi.fn();
    persistRuntimeControlSanitizationSignal(
      {
        removedQueryParams: ['demo'],
        removedStorageKeys: ['isTestMode'],
        path: '/banking'
      },
      { setItem }
    );

    expect(setItem).toHaveBeenCalledTimes(1);
    expect(setItem.mock.calls[0]?.[0]).toBe('reckley.runtime_control_sanitization');
    const payload = JSON.parse(setItem.mock.calls[0]?.[1] ?? '{}') as {
      removedQueryParams: string[];
      removedStorageKeys: string[];
      path: string;
      timestamp: string;
    };
    expect(payload.removedQueryParams).toEqual(['demo']);
    expect(payload.removedStorageKeys).toEqual(['isTestMode']);
    expect(payload.path).toBe('/banking');
    expect(typeof payload.timestamp).toBe('string');
  });

  it('does not throw when storage write fails', () => {
    expect(() => {
      persistRuntimeControlSanitizationSignal(
        {
          removedQueryParams: ['demo'],
          removedStorageKeys: ['isTestMode'],
          path: '/banking'
        },
        {
          setItem: () => {
            throw new Error('quota exceeded');
          }
        }
      );
    }).not.toThrow();
  });
});
