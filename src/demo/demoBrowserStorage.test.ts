/**
 * A demo's `localStorage` is thrown away with the page.
 *
 * The app writes to `localStorage` from a dozen places that know nothing of
 * the demo. This is the one place that does: in a demo, they all write to
 * memory, and the browser's real storage is as the visitor left it.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { installDemoBrowserStorage } from './demoBrowserStorage';

const production = { MODE: 'production', DEV: false, PROD: true };
const development = { MODE: 'development', DEV: true, PROD: false };

describe('the browser storage a demo is given', () => {
  const real = window.localStorage;

  beforeEach(() => {
    real.clear();
  });

  afterEach(() => {
    // The page load that ends a demo, for the storage as for the session.
    Object.defineProperty(window, 'localStorage', { configurable: true, value: real });
    real.clear();
    window.history.replaceState({}, '', '/');
  });

  it('takes every write a demo makes, and gives the real storage none of them', () => {
    window.history.replaceState({}, '', '/dashboard?demo=true');

    expect(installDemoBrowserStorage(production)).toBe(true);

    // As the app's own writers do it: the bare global, no knowledge of a demo.
    localStorage.setItem('money_management_notifications', '[{"title":"Budget Warning"}]');
    localStorage.setItem('account_balance_demo-account-isa', '480676.16');

    expect(localStorage.getItem('account_balance_demo-account-isa')).toBe('480676.16');
    expect(localStorage.length).toBe(2);
    expect(localStorage.key(0)).toBe('money_management_notifications');
    expect(real.length).toBe(0);

    localStorage.removeItem('account_balance_demo-account-isa');
    expect(localStorage.getItem('account_balance_demo-account-isa')).toBeNull();
    localStorage.clear();
    expect(localStorage.length).toBe(0);
  });

  it('carries in the visitor’s cookie choice and theme, and nothing else of theirs', () => {
    real.setItem('wt_consent', 'essential');
    real.setItem('money_management_theme', 'dark');
    real.setItem('money_management_notifications', '[{"title":"A real person’s alert"}]');
    real.setItem('onboardingCompleted', 'true');
    window.history.replaceState({}, '', '/dashboard?demo=true');

    installDemoBrowserStorage(production);

    expect(localStorage.getItem('wt_consent')).toBe('essential');
    expect(localStorage.getItem('money_management_theme')).toBe('dark');
    expect(localStorage.getItem('money_management_notifications')).toBeNull();
    expect(localStorage.getItem('onboardingCompleted')).toBeNull();
  });

  it('carries nothing out: a choice changed in the demo is not the browser’s', () => {
    real.setItem('money_management_theme', 'dark');
    window.history.replaceState({}, '', '/dashboard?demo=true');
    installDemoBrowserStorage(production);

    localStorage.setItem('money_management_theme', 'light');

    expect(real.getItem('money_management_theme')).toBe('dark');
  });

  it('leaves the real storage in place outside a demo', () => {
    window.history.replaceState({}, '', '/dashboard');

    expect(installDemoBrowserStorage(production)).toBe(false);
    expect(window.localStorage).toBe(real);
  });

  it('leaves the DEV Money preview on the real storage, because it reloads to read what it wrote', () => {
    window.history.replaceState({}, '', '/dashboard?demo=true&mnyimport=local');

    expect(installDemoBrowserStorage(development)).toBe(false);
    expect(window.localStorage).toBe(real);
  });
});
