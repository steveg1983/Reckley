/**
 * What is left of SecurityService: settings and session timeout. The
 * lockout went on 2 January 2027: nothing ever counted a failed sign-in. Its own audit log went on 27 December 2026: the Audit Logs page
 * reads the ledger's real record (types/ledgerHistory). Everything else it used to expose
 * — two-factor, biometrics, encryptData/decryptData — was removed, because
 * the August ruling recorded in `SecuritySettings.tsx` had already found it
 * dead and taken away the toggles, leaving the implementations behind.
 *
 * The harness shrank with it. It used to inject a WebAuthn credentials
 * container, a PublicKeyCredential constructor, a location and a full
 * SubtleCrypto, because the deleted methods needed all four. What remains
 * needs storage and a clock.
 */
import { describe, it, expect, vi } from 'vitest';
import { SecurityService, type SecurityServiceOptions } from '../securityService';

const createStorageMock = () => {
  const store = new Map<string, string>();
  return {
    getItem: vi.fn((key: string) => (store.has(key) ? store.get(key)! : null)),
    setItem: vi.fn((key: string, value: string) => {
      store.set(key, value);
    }),
    dump: () => Object.fromEntries(store)
  };
};

const createLogger = () => ({
  log: vi.fn(),
  warn: vi.fn(),
  error: vi.fn()
});

const buildService = (overrides: Partial<SecurityServiceOptions> = {}) => {
  const storage = overrides.storage ?? createStorageMock();
  const logger = createLogger();

  const service = new SecurityService({
    storage,
    now: overrides.now,
    logger
  });

  return { service, storage, logger };
};

describe('SecurityService', () => {
  it('returns default settings when storage is empty', () => {
    const { service } = buildService();
    expect(service.getSecuritySettings()).toMatchObject({
      sessionTimeout: 30
    });
  });

  it('carries no setting for a protection it does not provide', () => {
    // The August ruling's point, kept as a test rather than a memory: a
    // settings object that reports `encryptionEnabled` while encrypting
    // nothing is the same false statement as a toggle that does nothing.
    const settings = service_settings();

    expect(settings).not.toHaveProperty('encryptionEnabled');
    expect(settings).not.toHaveProperty('twoFactorEnabled');
    expect(settings).not.toHaveProperty('biometricEnabled');
    expect(settings).not.toHaveProperty('readOnlyMode');
  });

  it('keeps a changed setting, and writes no log of its own', () => {
    const { service, storage } = buildService();

    service.updateSecuritySettings({ sessionTimeout: 45 });

    expect(storage.setItem).toHaveBeenCalledWith(
      'security_settings',
      expect.stringContaining('"sessionTimeout":45')
    );
    expect(Object.keys(storage.dump())).toEqual(['security_settings']);
  });
});

function service_settings(): Record<string, unknown> {
  const storage = createStorageMock();
  const service = new SecurityService({
    storage,
    logger: createLogger()
  });
  return service.getSecuritySettings() as unknown as Record<string, unknown>;
}
