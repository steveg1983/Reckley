/**
 * The page, the server, Apple's file and the shell agree on how a bank's return
 * reaches the app. Swift is not in CI and nothing compiles the four together,
 * so a rename in one would build green everywhere and strand the return.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createStateToken, decodeStateToken } from '../../../api/_lib/state';
import { APP_RETURN_ADDRESS, APP_RETURN_PLUGIN, APP_RETURN_PREFIX, isAppReturn } from './appReturn';

const read = (path: string): string => readFileSync(join(process.cwd(), path), 'utf8');
const shell = (file: string): string => read(`apps/mobile/ios/App/App/${file}`);

describe('the state a connection carries', () => {
  beforeEach(() => vi.stubEnv('BANKING_STATE_SECRET', 'a secret for tests only'));
  afterEach(() => vi.unstubAllEnvs());

  it('says it began in the app, and still names whose it is', () => {
    const state = createStateToken('user-1', true);
    expect(isAppReturn(state)).toBe(true);
    expect(decodeStateToken(state)?.userId).toBe('user-1');
  });

  it('says nothing for the website', () => {
    const state = createStateToken('user-1');
    expect(isAppReturn(state)).toBe(false);
    expect(decodeStateToken(state)?.userId).toBe('user-1');
  });

  it('is refused when the signed part has been changed, prefix or not', () => {
    const [payload] = createStateToken('user-1').split('.');
    expect(decodeStateToken(`${APP_RETURN_PREFIX}${payload}.forged`)).toBeNull();
    expect(decodeStateToken(APP_RETURN_PREFIX)).toBeNull();
  });
});

describe('the four places it is spelled', () => {
  it('Apple is told to open the app for that state on that page, and for nothing else', () => {
    const file: unknown = JSON.parse(read('public/.well-known/apple-app-site-association'));
    expect(file).toMatchObject({
      applinks: { details: [{ components: [{ '/': '/auth/callback', '?': { state: `${APP_RETURN_PREFIX}*` } }] }] },
      webcredentials: { apps: ['VT6W829WRX.com.wealthtracker.mobile'] },
    });
    expect(shell('App.entitlements')).toContain('<string>applinks:www.reckley.co.uk</string>');
  });

  it('the shell claims the button\'s address and takes the same page', () => {
    const { protocol, host, pathname } = new URL(APP_RETURN_ADDRESS);
    const scheme = protocol.replace(':', '');
    expect(shell('Info.plist')).toContain(`<string>${scheme}</string>`);
    expect(shell('ReckleyBankReturn.swift')).toContain(`static let scheme = "${scheme}"`);
    expect(shell('ReckleyBankReturn.swift')).toContain(`static let path = "/${host}${pathname}"`);
  });

  it('the shell registers the name the page asks for', () => {
    expect(shell('ReckleyBankReturn.swift')).toContain(`public let jsName = "${APP_RETURN_PLUGIN}"`);
    expect(shell('ReckleyBridgeViewController.swift')).toContain('registerPluginInstance(ReckleyBankReturnPlugin())');
    expect(read('apps/mobile/ios/App/App.xcodeproj/project.pbxproj')).toContain('ReckleyBankReturn.swift in Sources');
  });
});
