/**
 * THE BROWSER, as jsdom does not quite provide it.
 *
 * Split out of `src/test/setup.ts` in the mount slice's second half, and the
 * split is along the only line that matters in a repository with two editions.
 * `setup.ts` does two different kinds of thing:
 *
 *   MOCKS      Clerk, `AuthContext`, `AppContextSupabase` — the CLOUD, replaced
 *              so that a component test does not need a sign-in;
 *   SHIMS      matchMedia, IntersectionObserver, ResizeObserver, IndexedDB, a
 *              deterministic clock — the browser APIs jsdom is missing.
 *
 * The desktop mount test needs every shim and NOT ONE of the mocks: its whole
 * subject is the REAL `AppContextSupabase` booting a REAL `LocalDataPort`, and
 * a suite that mocked the state layer would be asserting that a mock renders.
 * So the shims are here, `setup.ts` imports them and adds the mocks, and
 * `setup.desktop.ts` imports them and adds nothing.
 *
 * A second copy of this file would be the drift this repository keeps finding:
 * a browser API stubbed in one run and missing in another, discovered as a
 * failure in whichever suite was touched last.
 */

import React from 'react';
import { configure } from '@testing-library/react';
import { vi } from 'vitest';

// HOW LONG THE DOM IS ALLOWED TO TAKE TO SETTLE.
//
// Not a shim, strictly — but it lives here for the reason the header gives, in
// the one file BOTH jsdom runs import, because the alternative is the same line
// in two setup files and the drift that always follows.
//
// `findBy*` and `waitFor` default to a 1000ms `asyncUtilTimeout`, which was
// configured nowhere, so all 127 test files that use them carried it. That
// number is a WALL-CLOCK bound, and it was being asked to stand in for a
// correctness bound — which it is not. The work it fences is a React render and
// the microtask queue behind it: a few milliseconds of actual computation,
// which the scheduler is free to defer for arbitrarily longer under v8 coverage
// instrumentation plus a worker per core all doing the same thing.
//
// Measured, on a 16-core machine, one full `vitest run --coverage`:
//
//   at rest             6 tests over 1000ms, 17 more between 700 and 999ms
//   at 4x oversubscribe 68 tests over 1000ms, 67 more between 700 and 999ms
//
// and, in the second, four sibling cases in AccountTransactions.addTransaction
// doing identical work finished at 677ms, 731ms, 928ms and 1476ms. The last one
// failed. Nothing about it differed from the third except which worker it drew.
// That is the whole flake: a test does not become wrong when the machine is
// busy, and 1000ms cannot tell the two apart.
//
// 5000ms is not a licence to be slow — a genuinely stuck query still fails,
// just five seconds later, well inside the 30s `testTimeout`. It is the
// difference between measuring the app and measuring the runner's load average.
configure({ asyncUtilTimeout: 5000 });

// A plain function, not a `vi.fn`: a test's own `vi.restoreAllMocks()` would
// strip the implementation off one, and every later render would read
// `.matches` of undefined.
Object.defineProperty(window, 'matchMedia', {
  writable: true,
  value: (query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addListener: vi.fn(), // deprecated
    removeListener: vi.fn(), // deprecated
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    dispatchEvent: vi.fn(),
  }),
});

// Provide noop scrollTo to silence jsdom warnings during modal transitions
window.scrollTo = vi.fn();

// Mock localStorage with proper implementation
const localStorageMock = (() => {
  let store: Record<string, string> = {};
  
  return {
    getItem: vi.fn((key: string) => store[key] || null),
    setItem: vi.fn((key: string, value: string) => {
      store[key] = value.toString();
    }),
    removeItem: vi.fn((key: string) => {
      delete store[key];
    }),
    clear: vi.fn(() => {
      store = {};
    }),
    get length() {
      return Object.keys(store).length;
    },
    key: vi.fn((index: number) => {
      const keys = Object.keys(store);
      return keys[index] || null;
    }),
  };
})();

global.localStorage = localStorageMock as Storage;

// Expose React globally for legacy test files using classic runtime
(global as unknown as { React?: typeof React }).React = React;

// Mock sessionStorage with similar implementation
const sessionStorageMock = (() => {
  let store: Record<string, string> = {};

  return {
    getItem: vi.fn((key: string) => store[key] ?? null),
    setItem: vi.fn((key: string, value: string) => {
      store[key] = value.toString();
    }),
    removeItem: vi.fn((key: string) => {
      delete store[key];
    }),
    clear: vi.fn(() => {
      store = {};
    }),
    get length() {
      return Object.keys(store).length;
    },
    key: vi.fn((index: number) => Object.keys(store)[index] ?? null),
  };
})();

global.sessionStorage = sessionStorageMock as Storage;

// Mock IntersectionObserver
global.IntersectionObserver = class MockIntersectionObserver implements IntersectionObserver {
  readonly root: Element | Document | null = null;
  readonly rootMargin = '0px';
  readonly thresholds: ReadonlyArray<number> = [];

  constructor(_callback: IntersectionObserverCallback) {}
  disconnect(): void {}
  observe(): void {}
  unobserve(): void {}
  takeRecords(): IntersectionObserverEntry[] {
    return [];
  }
} as typeof IntersectionObserver;

// Mock IndexedDB
import 'fake-indexeddb/auto';

// Mock ResizeObserver
global.ResizeObserver = class MockResizeObserver implements ResizeObserver {
  constructor(_callback: ResizeObserverCallback) {}
  observe(): void {}
  unobserve(): void {}
  disconnect(): void {}
} as typeof ResizeObserver;

// Mock crypto for tests that use encryption
Object.defineProperty(global, 'crypto', {
  value: {
    getRandomValues: vi.fn((array: Uint8Array) => {
      for (let i = 0; i < array.length; i++) {
        array[i] = Math.floor(Math.random() * 256);
      }
      return array;
    }),
    randomUUID: vi.fn(() => 'test-uuid-' + Math.random().toString(36).substr(2, 9)),
    subtle: {
      encrypt: vi.fn(),
      decrypt: vi.fn(),
      generateKey: vi.fn(),
      exportKey: vi.fn(),
      importKey: vi.fn(),
    },
  } as Crypto,
  writable: true,
});

// Mock performance API
Object.defineProperty(global, 'performance', {
  value: {
    now: vi.fn(() => Date.now()),
    mark: vi.fn(),
    measure: vi.fn(),
    getEntriesByType: vi.fn(() => []),
    getEntriesByName: vi.fn(() => []),
    timing: {
      navigationStart: 0,
      responseStart: 100,
    },
  },
  writable: true,
});

// Mock PerformanceObserver
global.PerformanceObserver = class MockPerformanceObserver implements PerformanceObserver {
  constructor(_callback: PerformanceObserverCallback) {}
  observe(): void {}
  disconnect(): void {}
  takeRecords(): PerformanceEntryList {
    return [];
  }
} as typeof PerformanceObserver;

// Mock fetch
global.fetch = vi.fn();

// Mock console methods to reduce noise in tests
global.console = {
  ...console,
  error: vi.fn(),
  warn: vi.fn(),
  log: vi.fn(),
  info: vi.fn(),
};

// Mock Date.now for consistent testing
vi.setSystemTime(new Date('2025-01-20T10:00:00Z'));

// Mock requestAnimationFrame
global.requestAnimationFrame = vi.fn((callback) => {
  return setTimeout(callback, 16);
});
global.cancelAnimationFrame = vi.fn((id) => {
  clearTimeout(id);
});

// WEB CRYPTO — a SHIM, and worth being precise about which kind.
//
// jsdom supplies `crypto.getRandomValues` and an object at `crypto.subtle`,
// but that object is a stub: `deriveKey` is not a function. So a feature
// built on PBKDF2 + AES-GCM typechecks, runs in every real browser, and dies
// only under test — the worst shape a gap can have.
//
// Node's `webcrypto` is the SAME SPEC and the same algorithms, so this is a
// polyfill rather than a mock: the backup encryption tests exercise real
// cryptography and would catch a real break. Nothing here is faked, and no
// test may assert against a stubbed cipher.
import { webcrypto } from 'node:crypto';

if (typeof globalThis.crypto?.subtle?.deriveKey !== 'function') {
  Object.defineProperty(globalThis, 'crypto', {
    value: webcrypto,
    configurable: true,
    writable: true,
  });
}
