import { KEY_PREFIX } from '../brand';
import { encryptedStorage, STORAGE_KEYS } from './encryptedStorageService';
import { indexedDBService } from './indexedDBService';
import { usesMemoryLedger } from '../utils/runtimeMode';

// Re-export STORAGE_KEYS for external use
export { STORAGE_KEYS } from './encryptedStorageService';

interface StorageAdapter {
  isReady: boolean;
  init(): Promise<void>;
  get<T>(key: string): Promise<T | null>;
  set<T>(key: string, value: T): Promise<void>;
  remove(key: string): Promise<void>;
  clear(): Promise<void>;
}

interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem?(key: string): void;
  key?(index: number): string | null;
  length?: number;
}

type Logger = Pick<Console, 'log' | 'warn' | 'error'>;

export interface SecureStorageAdapterOptions {
  localStorage?: StorageLike | null;
  sessionStorage?: StorageLike | null;
  setIntervalFn?: typeof setInterval;
  clearIntervalFn?: typeof clearInterval;
  setTimeoutFn?: typeof setTimeout;
  clearTimeoutFn?: typeof clearTimeout;
  logger?: Logger;
}

/**
 * THE DEMO'S LEDGER LIVES HERE AND NOWHERE ELSE.
 *
 * In a demo session every method below answers from this map and the browser's
 * stores are not touched: not IndexedDB, not localStorage, in either direction.
 *
 * The reason is one specific harm. The first time somebody signs in on a
 * browser, `autoSyncService` reads the ledger keys out of this adapter and, if
 * their account is empty, uploads what it finds. Sample data written to the
 * real store would therefore become a new customer's opening ledger: ten
 * invented years in an account that is meant to hold their money. Keeping the
 * demo out of the real store is what makes that impossible rather than
 * unlikely, and it is why the choice is made HERE, under every caller, and not
 * by each of the six modules that import this singleton.
 *
 * Asked PER CALL, never remembered: the moment the address stops saying
 * `demo=true` the map is dropped and the real store answers again, so a
 * visitor who goes from the demo to signing up in the same page load cannot
 * carry the sample with them.
 *
 * Values are kept as the JSON the real store would have written, so a record
 * comes back exactly as it would from disk: dates as strings, no shared
 * references, nothing a reload would have changed.
 *
 * A reload starts the demo again. That is said on the demo's banner.
 */
let memoryLedger: Map<string, string> | null = null;

const demoLedger = (): Map<string, string> | null => {
  if (!usesMemoryLedger(import.meta.env)) {
    memoryLedger = null;
    return null;
  }
  memoryLedger ??= new Map<string, string>();
  return memoryLedger;
};

export class SecureStorageAdapter implements StorageAdapter {
  private _isReady = false;
  private migrationCompleted = false;
  private readonly localStorageRef: StorageLike | null;
  private readonly sessionStorageRef: StorageLike | null;
  private readonly setIntervalFn: typeof setInterval;
  private readonly clearIntervalFn: typeof clearInterval;
  private readonly setTimeoutFn: typeof setTimeout;
  private readonly clearTimeoutFn: typeof clearTimeout;
  private readonly logger: Logger;
  private cleanupInterval?: ReturnType<typeof setInterval>;
  private initialCleanupTimeout?: ReturnType<typeof setTimeout>;

  constructor(options: SecureStorageAdapterOptions = {}) {
    const defaultLocalStorage = typeof window !== 'undefined' ? window.localStorage : null;
    const defaultSessionStorage = typeof window !== 'undefined' ? window.sessionStorage : null;

    this.localStorageRef = options.localStorage ?? defaultLocalStorage;
    this.sessionStorageRef = options.sessionStorage ?? defaultSessionStorage;
    this.setIntervalFn = options.setIntervalFn ?? setInterval.bind(globalThis);
    this.clearIntervalFn = options.clearIntervalFn ?? clearInterval.bind(globalThis);
    this.setTimeoutFn = options.setTimeoutFn ?? setTimeout.bind(globalThis);
    this.clearTimeoutFn = options.clearTimeoutFn ?? clearTimeout.bind(globalThis);
    const defaultLogger = typeof console !== 'undefined'
      ? console
      : { log: () => {}, warn: () => {}, error: () => {} };
    this.logger = options.logger ?? defaultLogger;
  }

  get isReady(): boolean {
    return this._isReady;
  }

  async init(): Promise<void> {
    try {
      // Initialize IndexedDB
      await indexedDBService.init();
      
      // Check if migration is needed
      const migrationFlag = this.sessionStorageRef?.getItem('wt_migration_completed');
      if (!migrationFlag) {
        await this.migrateFromLocalStorage();
        this.sessionStorageRef?.setItem('wt_migration_completed', 'true');
      }
      
      this._isReady = true;
      
      // Schedule periodic cleanup
      this.scheduleCleanup();
    } catch (error) {
      this.logger.error('Failed to initialize secure storage:', error);
      // Fallback to localStorage if IndexedDB fails
      this._isReady = true;
    }
  }

  private async migrateFromLocalStorage(): Promise<void> {
    if (!this.localStorageRef) {
      this.logger.warn('LocalStorage unavailable; skipping migration');
      return;
    }

    this.logger.log('Starting migration from localStorage to encrypted IndexedDB...');
    
    const keysToMigrate: string[] = [
      STORAGE_KEYS.ACCOUNTS,
      STORAGE_KEYS.TRANSACTIONS,
      STORAGE_KEYS.BUDGETS,
      STORAGE_KEYS.GOALS,
      STORAGE_KEYS.TAGS,
      STORAGE_KEYS.RECURRING,
      STORAGE_KEYS.CATEGORIES,
      STORAGE_KEYS.PREFERENCES,
      STORAGE_KEYS.THEME,
      STORAGE_KEYS.ACCENT_COLOR,
      STORAGE_KEYS.NOTIFICATIONS,
      STORAGE_KEYS.BUDGET_ALERTS,
      STORAGE_KEYS.ALERT_THRESHOLD,
      STORAGE_KEYS.LARGE_TRANSACTION_ALERTS,
      STORAGE_KEYS.LARGE_TRANSACTION_THRESHOLD,
    ];

    // Add other keys that start with wealthtracker_ or money_management_
    const storageLength = this.localStorageRef?.length ?? 0;
    for (let i = 0; i < storageLength; i++) {
      const key = this.localStorageRef?.key?.(i);
      if (key && (key.startsWith(`${KEY_PREFIX}_`) || key.startsWith('wealthtracker_') || key.startsWith('money_management_'))) {
        if (!keysToMigrate.includes(key)) {
          keysToMigrate.push(key);
        }
      }
    }

    try {
      await encryptedStorage.migrateFromLocalStorage(keysToMigrate);
      this.logger.log('Migration completed successfully');
      this.migrationCompleted = true;
    } catch (error) {
      this.logger.error('Migration failed:', error);
    }
  }

  async get<T>(key: string): Promise<T | null> {
    const demo = demoLedger();
    if (demo) {
      const held = demo.get(key);
      return held === undefined ? null : JSON.parse(held) as T;
    }

    try {
      // Try encrypted storage first
      const data = await encryptedStorage.getItem<T>(key);
      if (data !== null) {
        return data;
      }

      // Fallback to localStorage if not found in IndexedDB
      if (!this.migrationCompleted) {
        const localData = this.localStorageRef?.getItem(key);
        if (localData) {
          try {
            return JSON.parse(localData) as T;
          } catch (error) {
            // Data is corrupted - clean it up instead of returning unparseable data
            this.logger.warn(`Removing corrupted data from localStorage key: ${key}`, error);
            this.localStorageRef?.removeItem?.(key);
            return null;
          }
        }
      }

      return null;
    } catch (error) {
      this.logger.error(`Error getting ${key}:`, error);
      // Final fallback to localStorage
      const localData = this.localStorageRef?.getItem(key);
      if (localData) {
        try {
          return JSON.parse(localData) as T;
        } catch (parseError) {
          // Data is corrupted - clean it up instead of returning unparseable data
          this.logger.warn(`Removing corrupted data from localStorage key: ${key}`, parseError);
          this.localStorageRef?.removeItem?.(key);
          return null;
        }
      }
      return null;
    }
  }

  /**
   * Keys holding the user's own records rather than a cached or derived copy.
   *
   * Membership decides ONE thing that matters more than the encryption flag it
   * is named for: everything outside this list is stored with a 30-day expiry
   * and is deleted on the first read after it lapses. Categories, splits and
   * dismissals were outside it, so a local dataset lost its category tree a
   * month after the last write — and a restored backup would have evaporated
   * the same way. They are the user's records; they do not expire.
   */
  private static readonly FINANCIAL_KEYS: readonly string[] = [
    STORAGE_KEYS.ACCOUNTS,
    STORAGE_KEYS.TRANSACTIONS,
    STORAGE_KEYS.TRANSACTION_SPLITS,
    STORAGE_KEYS.CATEGORIES,
    STORAGE_KEYS.BUDGETS,
    STORAGE_KEYS.GOALS,
    STORAGE_KEYS.SUGGESTION_DISMISSALS,
    STORAGE_KEYS.EXPECTED_ITEMS,
    STORAGE_KEYS.EXPECTED_ITEM_SAYS,
    STORAGE_KEYS.DELETED_TRANSACTIONS,
    STORAGE_KEYS.IMPORT_RUNS,
  ];

  private isFinancialKey(key: string): boolean {
    return SecureStorageAdapter.FINANCIAL_KEYS.includes(key) ||
           key.includes('transaction') ||
           key.includes('account') ||
           key.includes('budget') ||
           key.includes('financial');
  }

  async set<T>(key: string, value: T): Promise<void> {
    const demo = demoLedger();
    if (demo) {
      demo.set(key, JSON.stringify(value));
      return;
    }

    try {
      const isFinancialData = this.isFinancialKey(key);

      // Store in encrypted storage
      await encryptedStorage.setItem(key, value, {
        encrypted: isFinancialData,
        expiryDays: isFinancialData ? undefined : 30, // Financial data doesn't expire
      });

      // Remove from localStorage if migration is complete
      if (this.migrationCompleted) {
        this.localStorageRef?.removeItem?.(key);
      }
    } catch (error) {
      this.logger.error(`Error setting ${key}:`, error);
      // Fallback to localStorage
      this.localStorageRef?.setItem(key, JSON.stringify(value));
    }
  }

  /**
   * Write several keys as ONE unit.
   *
   * Deliberately WITHOUT the localStorage fallback `set` has: falling back
   * per-key is exactly what would break the promise this method exists to make.
   * A caller that needs "all of these or none of them" — the local restore, the
   * local wipe — must be told the write failed, not handed a storage layer that
   * quietly did some of it somewhere else. Failure leaves storage untouched.
   */
  async setMany<T>(entries: ReadonlyArray<{ key: string; value: T }>): Promise<void> {
    if (entries.length === 0) return;

    const demo = demoLedger();
    if (demo) {
      for (const { key, value } of entries) demo.set(key, JSON.stringify(value));
      return;
    }

    await encryptedStorage.setItems(entries.map(({ key, value }) => {
      const isFinancialData = this.isFinancialKey(key);
      return {
        key,
        value,
        options: { encrypted: isFinancialData, expiryDays: isFinancialData ? undefined : 30 },
      };
    }));

    // The pre-migration copies would otherwise be read back the moment
    // IndexedDB returns null for a key this just emptied.
    if (this.migrationCompleted) {
      for (const { key } of entries) {
        this.localStorageRef?.removeItem?.(key);
      }
    }
  }

  async remove(key: string): Promise<void> {
    const demo = demoLedger();
    if (demo) {
      demo.delete(key);
      return;
    }

    try {
      await encryptedStorage.removeItem(key);
      this.localStorageRef?.removeItem?.(key); // Also remove from localStorage
    } catch (error) {
      this.logger.error(`Error removing ${key}:`, error);
      this.localStorageRef?.removeItem?.(key);
    }
  }

  async clear(): Promise<void> {
    const demo = demoLedger();
    if (demo) {
      demo.clear();
      return;
    }

    try {
      await encryptedStorage.clear();
      // Clear related localStorage keys
      const keysToRemove: string[] = [];
      const storageLength = this.localStorageRef?.length ?? 0;
      for (let i = 0; i < storageLength; i++) {
        const key = this.localStorageRef?.key?.(i);
        if (key && (key.startsWith(`${KEY_PREFIX}_`) || key.startsWith('wealthtracker_') || key.startsWith('money_management_'))) {
          keysToRemove.push(key);
        }
      }
      keysToRemove.forEach(key => this.localStorageRef?.removeItem?.(key));
    } catch (error) {
      this.logger.error('Error clearing storage:', error);
    }
  }

  // Schedule periodic cleanup of expired data
  private scheduleCleanup(): void {
    this.clearCleanupTimers();

    // Run cleanup every hour
    this.cleanupInterval = this.setIntervalFn(async () => {
      try {
        await encryptedStorage.cleanupExpiredData();
        await indexedDBService.cleanCache();
      } catch (error) {
        this.logger.error('Cleanup error:', error);
      }
    }, 60 * 60 * 1000); // 1 hour

    // Run initial cleanup after 5 seconds
    this.initialCleanupTimeout = this.setTimeoutFn(async () => {
      try {
        await encryptedStorage.cleanupExpiredData();
        await indexedDBService.cleanCache();
      } catch (error) {
        this.logger.error('Initial cleanup error:', error);
      }
    }, 5000);
  }

  private clearCleanupTimers(): void {
    if (this.cleanupInterval) {
      this.clearIntervalFn(this.cleanupInterval);
      this.cleanupInterval = undefined;
    }
    if (this.initialCleanupTimeout) {
      this.clearTimeoutFn(this.initialCleanupTimeout);
      this.initialCleanupTimeout = undefined;
    }
  }

  // Export data for backup
  async exportData(): Promise<Record<string, unknown>> {
    const demo = demoLedger();
    if (demo) {
      const held: Record<string, unknown> = {};
      for (const [key, value] of demo) held[key] = JSON.parse(value);
      return held;
    }
    return await encryptedStorage.exportData();
  }

  // Import data from backup
  async importData(data: Record<string, unknown>): Promise<void> {
    const demo = demoLedger();
    if (demo) {
      for (const [key, value] of Object.entries(data)) demo.set(key, JSON.stringify(value));
      return;
    }
    await encryptedStorage.importData(data, { encrypted: true });
  }

  // Get storage usage info
  async getStorageInfo(): Promise<{ usage: number; quota: number; percentUsed: number }> {
    return await encryptedStorage.getStorageInfo();
  }
  destroy(): void {
    this.clearCleanupTimers();
  }
}

// Create singleton instance
export const storageAdapter = new SecureStorageAdapter();

// Hook for React components
import { useEffect, useState } from 'react';
import { createScopedLogger } from '../loggers/scopedLogger';
const uiStorageLogger = createScopedLogger('useSecureStorage');

export function useSecureStorage<T>(key: string, initialValue: T): [T, (value: T) => Promise<void>, boolean] {
  const [value, setValue] = useState<T>(initialValue);
  const [isLoading, setIsLoading] = useState(true);
  const isReady = storageAdapter.isReady;

  useEffect(() => {
    const loadValue = async () => {
      try {
        const stored = await storageAdapter.get<T>(key);
        if (stored !== null) {
          setValue(stored);
        }
      } catch (error) {
        uiStorageLogger.error(`Error loading ${key}`, error as Error);
      } finally {
        setIsLoading(false);
      }
    };

    if (isReady) {
      loadValue();
    }
  }, [key, isReady]);

  const setStoredValue = async (newValue: T) => {
    setValue(newValue);
    await storageAdapter.set(key, newValue);
  };

  return [value, setStoredValue, isLoading];
}

export default storageAdapter;
