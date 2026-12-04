import { storageKey } from '../brand';
import CryptoJS from '../security/cryptoSuite';
import { indexedDBService } from './indexedDBService';
import type { JsonValue } from '../types/common';
import type { StorageOptions, StoredData, StorageItem, BulkStorageItem, StorageEstimate, ExportedData } from '../types/storage';

type StorageReader = Pick<Storage, 'getItem'>;
type StorageWriter = Pick<Storage, 'setItem' | 'removeItem'>;
type Logger = Pick<Console, 'error' | 'warn'>;
type _NavigatorStorage = Pick<StorageManager, 'estimate'>;

export interface EncryptedStorageServiceOptions {
  sessionStorage?: StorageWriter & StorageReader | null;
  localStorage?: StorageWriter & StorageReader | null;
  logger?: Logger;
  now?: () => number;
  keyGenerator?: () => string;
  navigatorRef?: Pick<Navigator, 'storage'> | null;
}

export class EncryptedStorageService {
  private encryptionKey: string;
  private storeName = 'secureData';
  private readonly sessionStorageRef: (StorageWriter & StorageReader) | null;
  private localStorageRef: (StorageWriter & StorageReader) | null;
  private readonly shouldResolveGlobalLocalStorage: boolean;
  private readonly logger: Logger;
  private readonly nowProvider: () => number;
  private readonly keyGenerator: () => string;
  private readonly navigatorRef: Pick<Navigator, 'storage'> | null;
  private memoryKey?: string;
  private hasWarnedAboutPurgedEntries = false;

  constructor(options: EncryptedStorageServiceOptions = {}) {
    // `undefined` means "resolve the real global"; an EXPLICIT null means
    // "no storage" (DI contract — `?? global` would silently defeat it).
    this.sessionStorageRef = options.sessionStorage === undefined
      ? (typeof sessionStorage !== 'undefined' ? sessionStorage : null)
      : options.sessionStorage;
    this.shouldResolveGlobalLocalStorage = options.localStorage === undefined;
    this.localStorageRef = options.localStorage === undefined
      ? (typeof localStorage !== 'undefined' ? localStorage : null)
      : options.localStorage;
    const fallbackLogger = typeof console !== 'undefined' ? console : undefined;
    this.logger = {
      error: options.logger?.error ?? (fallbackLogger?.error?.bind(fallbackLogger) ?? (() => {})),
      warn: options.logger?.warn ?? (fallbackLogger?.warn?.bind(fallbackLogger) ?? (() => {}))
    };
    this.nowProvider = options.now ?? (() => Date.now());
    this.keyGenerator =
      options.keyGenerator ??
      (() => CryptoJS.lib.WordArray.random(256 / 8).toString());
    this.navigatorRef = options.navigatorRef ?? (typeof navigator !== 'undefined' ? navigator : null);
    this.encryptionKey = this.getOrCreateEncryptionKey();
  }

  private getLocalStorage(): (StorageWriter & StorageReader) | null {
    if (this.shouldResolveGlobalLocalStorage && typeof window !== 'undefined' && window.localStorage) {
      if (this.localStorageRef !== window.localStorage) {
        this.localStorageRef = window.localStorage as (StorageWriter & StorageReader);
      }
    }
    return this.localStorageRef;
  }

  private getOrCreateEncryptionKey(): string {
    // The encrypted payloads live in IndexedDB, which persists across browser
    // sessions — so the key MUST persist too. The original session-scoped key
    // (sessionStorage dies with the tab) made every new session mint a fresh
    // key that could never read the previous session's data: permanent local
    // data loss plus a decrypt-error log storm on every load.
    //
    // Note on the security model: with the key stored client-side next to the
    // data, this is obfuscation against casual inspection, not protection
    // against an attacker with origin access — the same trade-off the
    // session-scoped key already made.
    const local = this.getLocalStorage();

    const persistedKey = this.tryReadKey(local);
    if (persistedKey) {
      return persistedKey;
    }

    // Migrate a legacy session-scoped key so data written earlier in THIS
    // session stays readable in future sessions.
    const legacySessionKey = this.tryReadKey(this.sessionStorageRef);
    if (legacySessionKey) {
      if (local) {
        this.tryWriteKey(local, legacySessionKey);
      }
      return legacySessionKey;
    }

    // This runs at module load (singleton construction): a storage write that
    // throws (quota full, lockdown modes) must degrade to the in-memory key,
    // never crash module evaluation and white-screen the app.
    const key = this.keyGenerator();
    if (local && this.tryWriteKey(local, key)) {
      return key;
    }
    if (this.sessionStorageRef && this.tryWriteKey(this.sessionStorageRef, key)) {
      return key;
    }
    if (!this.memoryKey) {
      this.memoryKey = key;
    }
    return this.memoryKey;
  }

  private tryReadKey(storage: (StorageWriter & StorageReader) | null): string | null {
    try {
      return storage?.getItem('wt_enc_key') ?? null;
    } catch {
      return null;
    }
  }

  private tryWriteKey(storage: StorageWriter & StorageReader, key: string): boolean {
    try {
      storage.setItem('wt_enc_key', key);
      return true;
    } catch {
      return false;
    }
  }

  /**
   * A record written by THIS key, provably — encrypt-then-MAC.
   *
   * ── WHY THIS EXISTS ────────────────────────────────────────────────────
   *
   * Without a tag, "was this written with my key?" could only be answered by
   * decrypting and hoping the result parsed. Decrypting with the WRONG key
   * yields garbage bytes, and garbage USUALLY fails JSON.parse — usually, not
   * always. On 28 Aug 2026 CI caught the gap for real: the self-heal spec,
   * which decrypts a record with a deliberately wrong key and expects null,
   * got the number 9 — garbage that happened to be valid JSON. The test was
   * flaky because the SERVICE was probabilistic. Measured afterwards, one
   * wrong-key read in roughly 850 decodes to something JSON.parse accepts.
   *
   * That is not only a test problem. A wrong-key read that happens to parse
   * hands a caller fabricated data in place of their own, which in a ledger
   * is the worst failure available: not an error, an untruth.
   *
   * So a record now carries a MAC over its ciphertext. Verification is a
   * fact, not a guess: the tag matches or it does not, and a mismatch is
   * reported as a failed decrypt exactly as an unparseable one always was.
   *
   * ── THE ORDER, AND THE SEPARATE KEY ────────────────────────────────────
   *
   * ENCRYPT-THEN-MAC: the tag covers the CIPHERTEXT, so a tampered or
   * foreign record is rejected without decrypting it at all. The MAC key is
   * derived from the encryption key rather than being it — one secret must
   * not drive two primitives.
   *
   * ── OLD RECORDS STILL OPEN ─────────────────────────────────────────────
   *
   * The envelope is VERSIONED and reads are backward compatible, because on
   * the device edition this store is not a cache — it is the ledger. Records
   * written before today have no tag and take the legacy path unchanged,
   * with its old probabilistic behaviour, which is the best that can be said
   * of data already on disk — each becomes checkable when next written.
   * Nothing legacy can be MISTAKEN for the new form: crypto-js emits
   * OpenSSL-style base64, so a bare ciphertext always begins 'U2FsdGVk'.
   */
  private static readonly ENVELOPE_V1 = 'wt1:';

  private macKeyFor(key: string): string {
    return CryptoJS.SHA256(`${key}:mac`).toString();
  }

  /** Length-safe, early-exit-free comparison of two hex tags. */
  private tagsMatch(a: string, b: string): boolean {
    if (a.length !== b.length) return false;
    let difference = 0;
    for (let i = 0; i < a.length; i += 1) {
      difference |= a.charCodeAt(i) ^ b.charCodeAt(i);
    }
    return difference === 0;
  }

  // Encrypt data. Takes `unknown` because that is what JSON.stringify takes —
  // narrowing it to JsonValue only forced every caller to cast back.
  private encrypt(data: unknown): string {
    const jsonString = JSON.stringify(data);
    const ciphertext = CryptoJS.AES.encrypt(jsonString, this.encryptionKey).toString();
    const tag = CryptoJS.HmacSHA256(ciphertext, this.macKeyFor(this.encryptionKey)).toString();
    return `${EncryptedStorageService.ENVELOPE_V1}${tag}:${ciphertext}`;
  }

  // Decrypt data. Throws on failure — getItem treats an undecryptable entry
  // as absent and purges it (no per-entry error logging here: entries written
  // under the legacy session-scoped key are expected casualties, and a log
  // storm on every load helps nobody).
  private decrypt(encryptedData: string): JsonValue {
    let payload = encryptedData;

    if (encryptedData.startsWith(EncryptedStorageService.ENVELOPE_V1)) {
      const body = encryptedData.slice(EncryptedStorageService.ENVELOPE_V1.length);
      const separator = body.indexOf(':');
      if (separator === -1) {
        throw new Error('Failed to decrypt data');
      }
      const tag = body.slice(0, separator);
      payload = body.slice(separator + 1);
      const expected = CryptoJS.HmacSHA256(payload, this.macKeyFor(this.encryptionKey)).toString();
      if (!this.tagsMatch(tag, expected)) {
        // Not written by this key — decided, not guessed. No amount of
        // lucky garbage can get past this line.
        throw new Error('Failed to decrypt data');
      }
    }

    const bytes = CryptoJS.AES.decrypt(payload, this.encryptionKey);
    const decryptedString = bytes.toString(CryptoJS.enc.Utf8);
    if (decryptedString === '') {
      throw new Error('Failed to decrypt data');
    }
    return JSON.parse(decryptedString) as JsonValue;
  }

  // READ-ONLY legacy support: old builds "compressed" with btoa — which is
  // not compression (base64 EXPANDS data ~33%) and throws
  // InvalidCharacterError on any non-Latin-1 character (Money-imported
  // category names hit exactly that in production). The write path no longer
  // compresses; this survives solely to read entries old builds stored.
  private decompress(data: string): string {
    return atob(data);
  }

  // Store data in IndexedDB with optional encryption
  async setItem<T>(key: string, value: T, options: StorageOptions = {}): Promise<void> {
    const { encrypted = true, expiryDays } = options;

    let processedData: T | string = value;

    // Encrypt if requested (values are otherwise stored as-is — see the
    // legacy note on decompress()).
    if (encrypted) {
      processedData = this.encrypt(value);
    }

    const now = this.nowProvider();
    const storedData: StoredData<T> = {
      data: processedData,
      timestamp: now,
      encrypted,
      compressed: false
    };

    // Add expiry if specified
    if (expiryDays) {
      storedData.expiry = now + expiryDays * 24 * 60 * 60 * 1000;
    }

    await indexedDBService.put(this.storeName, { key, ...storedData });
  }

  // Retrieve data from IndexedDB
  async getItem<T>(key: string): Promise<T | null> {
    try {
      const storedData = await indexedDBService.get<StoredData<T>>(this.storeName, key);

      if (!storedData) {
        return null;
      }

      // Check if data has expired
      if (storedData.expiry && Date.now() > storedData.expiry) {
        await this.removeItem(key);
        return null;
      }

      let data = storedData.data;

      // Decrypt if encrypted
      if (storedData.encrypted && typeof data === 'string') {
        try {
          data = this.decryptWithKeyRefresh(data) as T;
        } catch {
          // Written under a key nobody holds any more (the legacy
          // session-scoped scheme) — unreadable forever. Purge it so callers
          // fall back to their defaults cleanly and the failure never repeats.
          await this.removeItem(key);
          this.warnOnceAboutPurgedEntries(key);
          return null;
        }
      } else if (storedData.compressed && typeof data === 'string') {
        data = JSON.parse(this.decompress(data)) as T;
      }

      return data as T;
    } catch (error) {
      this.logger.error('Error retrieving data:', error as Error);
      return null;
    }
  }

  /**
   * Decrypt, and on failure re-read the persisted key once before giving up:
   * another tab may have minted/migrated the key AFTER this instance cached
   * its copy at construction. Without the retry, that cross-tab desync would
   * make the purge destroy data the persisted key can still decrypt.
   */
  private decryptWithKeyRefresh(encryptedData: string): JsonValue {
    try {
      return this.decrypt(encryptedData);
    } catch (error) {
      const latestKey =
        this.tryReadKey(this.getLocalStorage()) ?? this.tryReadKey(this.sessionStorageRef);
      if (latestKey && latestKey !== this.encryptionKey) {
        this.encryptionKey = latestKey;
        return this.decrypt(encryptedData); // still failing → caller purges
      }
      throw error;
    }
  }

  private warnOnceAboutPurgedEntries(firstKey: string): void {
    if (this.hasWarnedAboutPurgedEntries) return;
    this.hasWarnedAboutPurgedEntries = true;
    this.logger.warn(
      `Purged locally stored data that could not be decrypted (first key: "${firstKey}"). ` +
      'It was written under an old session-scoped encryption key and is unreadable; ' +
      'affected entries are removed so they regenerate cleanly.'
    );
  }

  // Remove item from storage
  async removeItem(key: string): Promise<void> {
    await indexedDBService.delete(this.storeName, key);
  }

  // Clear all encrypted storage
  async clear(): Promise<void> {
    await indexedDBService.clearStore(this.storeName);
  }

  // Get all keys
  async getAllKeys(): Promise<string[]> {
    return await indexedDBService.getAllKeys(this.storeName);
  }

  /**
   * Write several entries in ONE IndexedDB transaction.
   *
   * That is the property callers depend on, not just the speed: putBulk opens a
   * single readwrite transaction, so a failure on any entry aborts the lot and
   * storage is left exactly as it was. A restore is written through here for
   * precisely that reason — a per-key loop could leave a user with half of one
   * dataset and half of another.
   *
   * `T` is unconstrained (rather than `extends JsonValue`) so the app's own
   * row types can be written without a cast; `encrypt` and structured clone
   * both take anything JSON can carry.
   */
  async setItems<T = JsonValue>(items: Array<StorageItem<T>>): Promise<void> {
    const processedItems = await Promise.all(
      items.map(async ({ key, value, options }) => {
        const { encrypted = true, expiryDays } = options || {};

        let processedData: T | string = value;

        if (encrypted) {
          processedData = this.encrypt(value);
        }

        const now = this.nowProvider();
        const storedData: StoredData<T> = {
          data: processedData,
          timestamp: now,
          encrypted,
          compressed: false
        };

        if (expiryDays) {
          storedData.expiry = now + expiryDays * 24 * 60 * 60 * 1000;
        }

        const item: BulkStorageItem = { key, value: storedData };
        return item;
      })
    );

    await indexedDBService.putBulk(this.storeName, processedItems);
  }

  // Migrate data from localStorage to encrypted IndexedDB
  async migrateFromLocalStorage(keys: string[]): Promise<void> {
    const migrationItems: Array<StorageItem> = [];
    const storage = this.getLocalStorage();

    if (!storage) return;
    for (const key of keys) {
      const data = storage.getItem(key);
      if (data) {
        try {
          // Try to parse as JSON first
          const parsedData = JSON.parse(data);
          migrationItems.push({
            key,
            value: parsedData,
            options: { encrypted: true }
          });
        } catch {
          // If parsing fails, it might be a raw string value (like 'light' or 'blue')
          // Store it as-is
          migrationItems.push({
            key,
            value: data,
            options: { encrypted: true }
          });
          this.logger.warn(`Migrating non-JSON value for key ${key}: "${data}"`);
        }
      }
    }
    
    if (migrationItems.length > 0) {
      await this.setItems(migrationItems);
      
      // Remove from localStorage after successful migration
      for (const key of keys) {
        storage.removeItem(key);
      }
    }
  }

  // Clean up expired data
  async cleanupExpiredData(): Promise<void> {
    const keys = await this.getAllKeys();
    
    for (const key of keys) {
      const storedData = await indexedDBService.get<StoredData<JsonValue>>(this.storeName, key);
      
      if (storedData?.expiry && this.nowProvider() > storedData.expiry) {
        await this.removeItem(key);
      }
    }
  }

  // Export all data (for backup)
  async exportData(): Promise<ExportedData> {
    const keys = await this.getAllKeys();
    const exportedData: ExportedData = {};

    for (const key of keys) {
      const data = await this.getItem(key);
      if (data !== null) {
        exportedData[key] = data as JsonValue;
      }
    }

    return exportedData;
  }

  // Import data (from backup)
  async importData<T = JsonValue>(data: Record<string, T>, options: StorageOptions = {}): Promise<void> {
    const items = Object.entries(data).map(([key, value]) => ({
      key,
      value,
      options
    }));

    await this.setItems(items);
  }

  // Check storage usage
  async getStorageInfo(): Promise<StorageEstimate> {
    if (this.navigatorRef?.storage?.estimate) {
      const estimate = await this.navigatorRef.storage.estimate();
      const usage = estimate.usage || 0;
      const quota = estimate.quota || 0;
      const percentUsed = quota > 0 ? (usage / quota) * 100 : 0;

      return {
        usage,
        quota,
        percentUsed
      };
    }

    return {
      usage: 0,
      quota: 0,
      percentUsed: 0
    };
  }
}

// Create singleton instance
export const encryptedStorage = new EncryptedStorageService();

// Storage key constants.
//
// Two vocabularies, on purpose — see `brand.ts` for the full argument:
//   `storageKey(...)` — the data. These were `wealthtracker_*` until the 2026
//     rename; `lib/storageMigration.ts` copies every device's records across at
//     boot, and its test asserts this table and that module agree.
//   `money_management_*` — the preference set, which is also a wire format in
//     the cloud preferences document and in every backup file, and so is NOT
//     renamed. Nobody sees these strings; renaming them would cost a server-side
//     remap and a backup-file remap and buy nothing.
export const STORAGE_KEYS = {
  ACCOUNTS: storageKey('accounts'),
  TRANSACTIONS: storageKey('transactions'),
  TRANSACTION_SPLITS: storageKey('transaction_splits'),
  /** Sweep suggestions the user has refused for good (local/demo mirror). */
  SUGGESTION_DISMISSALS: storageKey('suggestion_dismissals'),
  BUDGETS: storageKey('budgets'),
  GOALS: storageKey('goals'),
  /**
   * Reports somebody built (local/demo mirror).
   *
   * NOT `money_management_custom_reports`. That key is the OLD, pre-seam home —
   * plain, unencrypted `localStorage`, written by the reports page directly —
   * and it is read exactly once per device by `customReportService`'s adoption
   * and then never again. Reusing its name here would make the migration read
   * its own output and lose the ability to tell "already adopted" from "not yet".
   */
  CUSTOM_REPORTS: storageKey('custom_reports'),
  /**
   * What is expected, as stored (local/demo mirror, owner 2 Dec 2026): items
   * made by hand and the says about single occurrences, each row in the
   * table's own shape.
   */
  EXPECTED_ITEMS: storageKey('expected_items'),
  EXPECTED_ITEM_SAYS: storageKey('expected_item_says'),
  /**
   * Undo (local/demo mirror, owner 3 Dec 2026): the Trash, and each file
   * import as one entry. See services/undo/browserUndoStore.
   */
  DELETED_TRANSACTIONS: storageKey('deleted_transactions'),
  IMPORT_RUNS: storageKey('import_runs'),
  TAGS: storageKey('tags'),
  RECURRING: storageKey('recurring'),
  CATEGORIES: storageKey('categories'),
  PREFERENCES: storageKey('preferences'),
  THEME: 'money_management_theme',
  ACCENT_COLOR: 'money_management_accent_color',
  NOTIFICATIONS: 'money_management_notifications',
  BUDGET_ALERTS: 'money_management_budget_alerts_enabled',
  ALERT_THRESHOLD: 'money_management_alert_threshold',
  LARGE_TRANSACTION_ALERTS: 'money_management_large_transaction_alerts_enabled',
  LARGE_TRANSACTION_THRESHOLD: 'money_management_large_transaction_threshold',
} as const;

export default encryptedStorage;
