import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook } from '@testing-library/react';
import type { Transaction } from '../../types';

/**
 * "New transaction" must mean a row that APPEARED during this session, never
 * one that merely loaded. The old implementation compared the newest row's
 * DATE to the wall clock — so any transaction dated in the future (a standing
 * order entered ahead of time) was announced as new on every page refresh,
 * forever, while nothing was actually being added.
 */
const mockApp = vi.hoisted(() => ({
  current: {
    transactions: [] as Transaction[],
    accounts: [] as unknown[],
    budgets: [] as unknown[],
    goals: [] as unknown[],
  },
}));
vi.mock('../../contexts/AppContextSupabase', () => ({
  useApp: () => mockApp.current,
}));

const logged = vi.hoisted(() => ({ items: [] as Array<{ title: string; description: string }> }));
vi.mock('../useActivityTracking', () => ({
  openActivityFeed: () => undefined,
  logActivity: (a: { title: string; description: string }) => { logged.items.push(a); },
}));

const alerts = vi.hoisted(() => ({ current: { largeTransactionAlertsEnabled: true, largeTransactionThreshold: 500 } }));
vi.mock('../../contexts/NotificationContext', () => ({ useNotifications: () => alerts.current }));
vi.mock('../useCurrencyDecimal', () => ({ useCurrencyDecimal: () => ({ displayCurrency: 'GBP' }) }));
const identity = vi.hoisted(() => ({ current: null as string | null }));
vi.mock('@identity', () => ({ useIdentityKey: () => identity.current }));
afterEach(() => { identity.current = null; });

import { useActivityLogger } from '../useActivityLogger';
import { keepActivityQuiet } from '../../utils/quietActivity';

// Tomorrow: the exact shape that made the old date-based check fire forever.
const futureDated = (id: string): Transaction => ({
  id,
  date: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString().slice(0, 10),
  description: `STANDING ORDER ${id}`,
  amount: 200,
  type: 'transfer',
  category: 'cat-1',
  accountId: 'acct-1',
} as unknown as Transaction);

describe('useActivityLogger transaction announcements', () => {
  beforeEach(() => {
    logged.items = [];
    localStorage.clear();
    mockApp.current = { transactions: [], accounts: [], budgets: [], goals: [] };
  });

  it('announces nothing when a session merely loads existing rows — even future-dated ones', () => {
    mockApp.current.transactions = [futureDated('t1'), futureDated('t2')];
    renderHook(() => useActivityLogger());

    expect(logged.items.filter(l => l.title === 'New Transaction')).toHaveLength(0);
  });

  it('announces nothing again on refresh (a fresh mount over the same data)', () => {
    mockApp.current.transactions = [futureDated('t1')];
    const first = renderHook(() => useActivityLogger());
    first.unmount();

    const second = renderHook(() => useActivityLogger());
    second.unmount();

    expect(logged.items.filter(l => l.title === 'New Transaction')).toHaveLength(0);
  });

  it('announces a row that appears after the baseline, exactly once', () => {
    mockApp.current.transactions = [futureDated('t1')];
    const hook = renderHook(() => useActivityLogger());

    mockApp.current = { ...mockApp.current, transactions: [futureDated('t1'), futureDated('t2')] };
    hook.rerender();
    hook.rerender(); // a second render with the same data must not re-announce

    const announcements = logged.items.filter(l => l.title === 'New Transaction');
    expect(announcements).toHaveLength(1);
  });
});

/**
 * WHERE a notification takes the user.
 *
 * Both of these used to land on a list: "X Balance Updated" opened the accounts
 * page, and "New Transaction" opened the whole transactions list with nothing
 * pointed at — which on fifty thousand rows is not an answer to either alert.
 * The destination travels as the `actionUrl` the bell already stores, so a
 * register deep link names the account and the row inside the URL itself and
 * nothing new has to be added to a record that is serialised into localStorage
 * and read back by builds that have not shipped yet.
 */
type LoggedActivity = { title: string; description: string; actionUrl?: string };

const loggedActivities = (): LoggedActivity[] => logged.items as LoggedActivity[];

const account = (id: string, name: string, balance: number) => ({
  id, name, balance, type: 'current', currency: 'GBP', lastUpdated: new Date('2026-01-01'),
});

describe('where a notification takes the user', () => {
  beforeEach(() => {
    logged.items = [];
    localStorage.clear();
    mockApp.current = { transactions: [], accounts: [], budgets: [], goals: [] };
  });

  it('sends a new transaction to its own row, in its own account’s register', () => {
    mockApp.current.transactions = [futureDated('t1')];
    const hook = renderHook(() => useActivityLogger());

    mockApp.current = { ...mockApp.current, transactions: [futureDated('t1'), futureDated('t2')] };
    hook.rerender();

    const announcement = loggedActivities().find(l => l.title === 'New Transaction');
    // The register's own deep link: it selects the row and centres it.
    expect(announcement?.actionUrl).toBe('/accounts/acct-1?txn=t2');
  });

  it('sends a balance alert to THAT account’s register, not the list of them', () => {
    identity.current = 'user_a';
    // A balance this browser has seen before, so the change is a change.
    localStorage.setItem('account_balance_acc-9', '100');
    mockApp.current.accounts = [account('acc-9', 'Synthetic Current', 250)];

    renderHook(() => useActivityLogger());

    const announcement = loggedActivities().find(l => l.title.endsWith('Balance Updated'));
    expect(announcement?.actionUrl).toBe('/accounts/acc-9');
  });

  it('says nothing about rows and balances written while it is kept quiet, then or later', () => {
    mockApp.current = { ...mockApp.current, transactions: [futureDated('t1')], accounts: [account('acc-9', 'Synthetic ISA', 100)] };
    const hook = renderHook(() => useActivityLogger());
    logged.items = [];

    const release = keepActivityQuiet();
    mockApp.current = {
      ...mockApp.current,
      transactions: [futureDated('t1'), futureDated('t2')],
      accounts: [account('acc-9', 'Synthetic ISA', 250)],
    };
    hook.rerender();
    release();
    mockApp.current = { ...mockApp.current, transactions: [...mockApp.current.transactions], accounts: [...mockApp.current.accounts] };
    hook.rerender();
    expect(logged.items).toHaveLength(0);

    // And it speaks again for the next one.
    mockApp.current = { ...mockApp.current, transactions: [...mockApp.current.transactions, futureDated('t3')] };
    hook.rerender();
    expect(logged.items.map((item) => item.title)).toEqual(['New Transaction']);
  });
});

/**
 * The bank's rows mostly come in while the app is shut (the hourly refresh), so
 * they are in the ledger when it opens and never "appear". A large payment
 * among them is said on the next visit, once.
 */
describe('a large payment that came in while the app was shut', () => {
  const payment = (id: string, amount: number, daysAgo = 1): Transaction => ({
    id, amount, type: 'expense', category: 'cat-1', accountId: 'acct-1', needsReview: true,
    date: new Date(Date.now() - daysAgo * 24 * 60 * 60 * 1000), description: `PAYMENT ${id}`,
  });
  const visit = (transactions: Transaction[]): string[] => {
    logged.items = [];
    mockApp.current = { ...mockApp.current, transactions, accounts: [account('acct-1', 'Synthetic Current', 100)] };
    renderHook(() => useActivityLogger()).unmount();
    return logged.items.map((item) => `${item.title}: ${item.description}`);
  };

  beforeEach(() => {
    localStorage.clear();
    identity.current = 'user_a';
    alerts.current = { largeTransactionAlertsEnabled: true, largeTransactionThreshold: 500 };
  });
  afterEach(() => { identity.current = null; });

  it('is said on the next visit and not the one after, and small ones are not', () => {
    // The first visit ever has nothing to compare with, so nothing is news.
    expect(visit([payment('t1', -900)])).toEqual([]);
    const next = [payment('t1', -900), payment('t2', -800), payment('t3', -5), payment('t4', -700, 60)];
    expect(visit(next)).toEqual(['Large Payment: PAYMENT t2']);
    expect(visit(next)).toEqual([]);
  });

  it('is not said again of payments already met when the amount is lowered', () => {
    expect(visit([payment('t1', -300)])).toEqual([]);
    alerts.current = { ...alerts.current, largeTransactionThreshold: 100 };
    expect(visit([payment('t1', -300)])).toEqual([]);
  });

  it('is remembered for one person and not for the next on the same browser', () => {
    visit([payment('t1', -5)]);
    identity.current = 'user_b';
    expect(visit([payment('t9', -900)])).toEqual([]);
    expect(localStorage.getItem('recentPaymentsMet:user_a')).toBe('["t1"]');
  });
});

it('shows a balance change in the account’s own currency', () => {
  identity.current = 'user_a';
  localStorage.setItem('account_balance_acc-e', '100');
  logged.items = [];
  mockApp.current = { transactions: [], accounts: [{ ...account('acc-e', 'Synthetic Euro', 150), currency: 'EUR' }], budgets: [], goals: [] };
  renderHook(() => useActivityLogger());
  expect(logged.items[0]).toMatchObject({ description: 'Balance changed by €50.00', currency: 'EUR' });
});

it('writes no balance to the browser when nobody is signed in, and still says it changed', () => {
  localStorage.clear();
  logged.items = [];
  const withBalance = (balance: number): typeof mockApp.current =>
    ({ transactions: [], accounts: [account('acc-1', 'Synthetic Current', balance)], budgets: [], goals: [] });

  mockApp.current = withBalance(100);
  const hook = renderHook(() => useActivityLogger());
  mockApp.current = withBalance(150);
  hook.rerender();

  expect(localStorage.length).toBe(0);
  expect(logged.items.map((item) => item.title)).toEqual(['Synthetic Current Balance Updated']);
});
