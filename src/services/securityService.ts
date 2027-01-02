interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

type Logger = Pick<Console, 'log' | 'warn' | 'error'>;

export interface SecurityServiceOptions {
  storage?: StorageLike | null;
  now?: () => number;
  logger?: Logger;
}

export interface SecuritySettings {
  sessionTimeout: number; // minutes
  lastLogin?: Date;
}

const SECURITY_SETTINGS_KEY = 'security_settings';

export class SecurityService {
  private settings: SecuritySettings;
  private storage: StorageLike | null;
  private nowProvider: () => number;
  private logger: Logger;

  constructor(options: SecurityServiceOptions = {}) {
    this.storage = options.storage ?? (typeof localStorage !== 'undefined' ? localStorage : null);
    this.nowProvider = options.now ?? (() => Date.now());
    const fallbackLogger = typeof console !== 'undefined' ? console : undefined;
    const noop = () => {};
    this.logger = {
      log: options.logger?.log ?? (fallbackLogger?.log?.bind(fallbackLogger) ?? noop),
      warn: options.logger?.warn ?? (fallbackLogger?.warn?.bind(fallbackLogger) ?? noop),
      error: options.logger?.error ?? (fallbackLogger?.error?.bind(fallbackLogger) ?? noop)
    };

    this.settings = this.loadSettings();
  }

  // Settings Management
  private loadSettings(): SecuritySettings {
    if (!this.storage) {
      return this.getDefaultSettings();
    }

    const stored = this.storage.getItem(SECURITY_SETTINGS_KEY);
    if (stored) {
      const parsed = JSON.parse(stored) as SecuritySettings;
      if (parsed.lastLogin) {
        parsed.lastLogin = new Date(parsed.lastLogin);
      }
      return parsed;
    }

    return this.getDefaultSettings();
  }

  private getDefaultSettings(): SecuritySettings {
    return {
      sessionTimeout: 30
    };
  }

  private saveSettings() {
    if (!this.storage) {
      return;
    }
    this.storage.setItem(SECURITY_SETTINGS_KEY, JSON.stringify(this.settings));
  }

  getSecuritySettings(): SecuritySettings {
    return { ...this.settings };
  }

  updateSecuritySettings(settings: Partial<SecuritySettings>) {
    this.settings = { ...this.settings, ...settings };
    this.saveSettings();
  }

  // Session Management
  checkSession(): boolean {
    if (!this.settings.lastLogin) {
      return false;
    }
    
    const sessionDuration = this.nowProvider() - this.settings.lastLogin.getTime();
    const timeoutMs = this.settings.sessionTimeout * 60 * 1000;
    
    return sessionDuration < timeoutMs;
  }

  updateLastActivity() {
    this.settings.lastLogin = new Date(this.nowProvider());
    this.saveSettings();
  }
}

export const securityService = new SecurityService();
