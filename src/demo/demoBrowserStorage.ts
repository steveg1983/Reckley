/**
 * A demo's `localStorage` is thrown away with the page.
 *
 * The demo's LEDGER was never the problem: it lives in a map
 * (services/storageAdapter). What the first preview showed (1 Dec 2026) is how
 * much else the app keeps in `localStorage`, from a dozen places that each
 * call it directly: the notifications a budget raised, a balance per account
 * for the activity log, the day the log last ran. After five minutes in the
 * demo the browser held eight balances and two budget warnings belonging to a
 * sample household, and the warnings would have been in the bell of whoever
 * signed up on that browser next.
 *
 * Teaching each of those writers about the demo is a rule nothing can hold
 * the next writer to. So the demo gets a `localStorage` of its own, in memory,
 * put in place before the app's first module runs, and every writer goes on
 * writing as it always has. Leaving a demo is a page load, and a page load
 * brings the real one back exactly as it was left.
 *
 * Two things are carried IN, because they are the visitor's own answers and
 * asking again would be rude: the cookie choice and the light/dark theme.
 * Nothing is carried out, those two included.
 *
 * If a browser refuses the swap, the demo runs on the real `localStorage` as
 * it would have without this file. The ledger is still in memory either way.
 */
import { usesMemoryLedger, type RuntimeModeEnv } from '../utils/runtimeMode';

const CARRIED_IN = ['wt_consent', 'money_management_theme'] as const;

class MemoryStorage implements Storage {
  [name: string]: unknown;

  readonly #entries = new Map<string, string>();

  get length(): number {
    return this.#entries.size;
  }

  clear(): void {
    this.#entries.clear();
  }

  getItem(key: string): string | null {
    return this.#entries.get(key) ?? null;
  }

  key(index: number): string | null {
    return [...this.#entries.keys()][index] ?? null;
  }

  removeItem(key: string): void {
    this.#entries.delete(key);
  }

  setItem(key: string, value: string): void {
    this.#entries.set(key, String(value));
  }
}

/** True when this page now has a `localStorage` of its own. */
export function installDemoBrowserStorage(env: RuntimeModeEnv): boolean {
  if (typeof window === 'undefined' || !usesMemoryLedger(env)) return false;

  try {
    const real = window.localStorage;
    const memory = new MemoryStorage();
    for (const key of CARRIED_IN) {
      const value = real.getItem(key);
      if (value !== null) memory.setItem(key, value);
    }
    Object.defineProperty(window, 'localStorage', { configurable: true, value: memory });
    return window.localStorage === memory;
  } catch {
    return false;
  }
}
