export interface RuntimeModeEnv {
  DEV?: boolean;
  MODE?: string;
  PROD?: boolean;
}

interface RuntimeStorageLike {
  getItem(key: string): string | null;
  removeItem(key: string): void;
}

interface RuntimeSessionStorageLike {
  setItem(key: string, value: string): void;
}

const isProductionRuntime = (env: RuntimeModeEnv): boolean =>
  env.PROD === true || env.MODE === 'production';

export const isRuntimeBypassAllowed = (env: RuntimeModeEnv): boolean => {
  if (isProductionRuntime(env)) {
    return false;
  }
  return env.DEV === true || env.MODE === 'development' || env.MODE === 'test';
};

/**
 * The demo is allowed everywhere, production included, since 1 Dec 2026: it is
 * the public demo at /demo.
 *
 * It was shut out of production builds beside `testMode`, and the two are not
 * alike. `testMode` is an auth bypass for end-to-end runs that sends a fixed
 * bearer token, and it stays shut out. The demo signs nobody in and reaches no
 * account: it is the SIGNED-OUT app over a ledger that exists only in the
 * page's memory (see `usesMemoryLedger`, and services/storageAdapter). What
 * made that safe to open is that the sample data can no longer be stored
 * where a later sign-in would find it and upload it.
 *
 * The parameter is kept so the one caller that asks by environment reads as
 * it did; the answer no longer depends on it.
 */
export const isDemoModeRuntimeAllowed = (_env: RuntimeModeEnv): boolean => true;
export const isAuthBypassRuntimeAllowed = isRuntimeBypassAllowed;

/** The demo's public address, and where it hands on to. */
export const DEMO_ENTRY_PATH = '/demo';
export const DEMO_APP_ADDRESS = '/dashboard?demo=true';

let demoSessionBegun = false;

/**
 * Is this page a demo?
 *
 * Once it is, it stays one until the page is unloaded. `?demo=true` on the
 * address is how a demo BEGINS; it is not what keeps it going.
 *
 * It was read from the address on every call, and the first walk through the
 * preview (1 Dec 2026) showed what that costs. Dozens of links and navigations
 * in the app build an address of their own, and the phone's bottom bar is four
 * of them: one tap dropped the flag, the page stopped being a demo, the ledger
 * in memory was let go and the visitor was put out on the landing page. Keeping
 * the flag on every address in the app is a rule nothing can enforce. Deciding
 * once is.
 *
 * So a demo is entered by a page load at a demo address and left by a page
 * load anywhere else, and in between the address is free to say what it likes
 * (components/DemoModeIndicator puts the flag back, so a reload restarts the
 * demo where the visitor was).
 */
export const isDemoSession = (): boolean => {
  if (demoSessionBegun) return true;
  if (typeof window === 'undefined') return false;
  demoSessionBegun = new URLSearchParams(window.location.search).get('demo') === 'true';
  return demoSessionBegun;
};

/**
 * For tests, which visit many addresses in one page: the page load that ends a
 * demo. `src/test/setup.ts` calls it after every test.
 */
export const __endDemoSession = (): void => {
  demoSessionBegun = false;
};

/**
 * Does the browser's ledger store live in memory for this page?
 *
 * Yes for a demo session, with one exception: the DEV-only Money preview
 * (`?demo=true&mnyimport=local`) writes a real file's ledger to storage and
 * RELOADS to read it, which memory would not survive.
 */
export const usesMemoryLedger = (env: RuntimeModeEnv): boolean => {
  if (!isDemoSession()) return false;
  const moneyPreview = env.DEV === true
    && new URLSearchParams(window.location.search).get('mnyimport') === 'local';
  return !moneyPreview;
};

const RUNTIME_CONTROL_QUERY_PARAMS = ['demo', 'testMode'] as const;
/** What a production build strips from the address: the auth bypass, never the demo. */
const PRODUCTION_STRIPPED_QUERY_PARAMS = ['testMode'] as const;
const RUNTIME_CONTROL_STORAGE_KEYS = ['isTestMode', 'demoMode'] as const;
const RUNTIME_CONTROL_SANITIZATION_SIGNAL_KEY = 'reckley.runtime_control_sanitization';

export type RuntimeControlQueryParam = typeof RUNTIME_CONTROL_QUERY_PARAMS[number];
export type RuntimeControlStorageKey = typeof RUNTIME_CONTROL_STORAGE_KEYS[number];

export interface RuntimeControlSearchSanitizationResult {
  sanitizedSearch: string;
  removedParams: RuntimeControlQueryParam[];
}

export interface RuntimeControlStorageSanitizationResult {
  removedAny: boolean;
  removedKeys: RuntimeControlStorageKey[];
}

export interface RuntimeControlSanitizationContext {
  removedQueryParams: RuntimeControlQueryParam[];
  removedStorageKeys: RuntimeControlStorageKey[];
  path: string;
}

export interface PersistedRuntimeControlSanitizationSignal extends RuntimeControlSanitizationContext {
  timestamp: string;
}

export const sanitizeRuntimeControlSearchWithDetails = (
  search: string,
  env: RuntimeModeEnv
): RuntimeControlSearchSanitizationResult => {
  const normalizedSearch = search.startsWith('?') ? search.slice(1) : search;
  const params = new URLSearchParams(normalizedSearch);
  const removedParams: RuntimeControlQueryParam[] = [];

  if (!isAuthBypassRuntimeAllowed(env)) {
    PRODUCTION_STRIPPED_QUERY_PARAMS.forEach((param) => {
      if (params.has(param)) {
        removedParams.push(param);
        params.delete(param);
      }
    });
  }

  const next = params.toString();
  return {
    sanitizedSearch: next ? `?${next}` : '',
    removedParams
  };
};

export const sanitizeRuntimeControlSearch = (search: string, env: RuntimeModeEnv): string => {
  return sanitizeRuntimeControlSearchWithDetails(search, env).sanitizedSearch;
};

/**
 * Copy the runtime-control params (demo/testMode) from an existing search into
 * a new params object. In-page navigations that call setSearchParams replace
 * the whole query string, so without this they'd drop the flag that keeps a
 * demo/test session alive and bounce the user out to the landing page. No-op in
 * production, where these params are sanitized out of the URL on load, so there
 * is nothing present to copy.
 */
export const preserveRuntimeControlParams = (
  current: URLSearchParams,
  next: Record<string, string> = {}
): Record<string, string> => {
  const merged: Record<string, string> = { ...next };
  RUNTIME_CONTROL_QUERY_PARAMS.forEach((param) => {
    const value = current.get(param);
    if (value !== null) {
      merged[param] = value;
    }
  });
  return merged;
};

export const sanitizeRuntimeControlStorageWithDetails = (
  env: RuntimeModeEnv,
  storage: RuntimeStorageLike | null | undefined
): RuntimeControlStorageSanitizationResult => {
  if (!storage || isRuntimeBypassAllowed(env)) {
    return {
      removedAny: false,
      removedKeys: []
    };
  }

  const removedKeys: RuntimeControlStorageKey[] = [];
  RUNTIME_CONTROL_STORAGE_KEYS.forEach((key) => {
    if (storage.getItem(key) !== null) {
      storage.removeItem(key);
      removedKeys.push(key);
    }
  });

  return {
    removedAny: removedKeys.length > 0,
    removedKeys
  };
};

export const sanitizeRuntimeControlStorage = (
  env: RuntimeModeEnv,
  storage: RuntimeStorageLike | null | undefined
): boolean => {
  return sanitizeRuntimeControlStorageWithDetails(env, storage).removedAny;
};

export const persistRuntimeControlSanitizationSignal = (
  context: RuntimeControlSanitizationContext,
  storage: RuntimeSessionStorageLike | null | undefined
): void => {
  if (!storage) {
    return;
  }

  const signal: PersistedRuntimeControlSanitizationSignal = {
    ...context,
    timestamp: new Date().toISOString()
  };

  try {
    storage.setItem(RUNTIME_CONTROL_SANITIZATION_SIGNAL_KEY, JSON.stringify(signal));
  } catch {
    // Ignore storage write failures so app bootstrap is never blocked.
  }
};
