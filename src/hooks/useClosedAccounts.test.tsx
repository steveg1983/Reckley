import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import { dataPort } from '@data';
import { __resetAppContextValue, __setAppContextValue } from '../test/mocks/AppContextSupabase';
import { useAccountCurrencies, useAccountNames, useKnownAccountNames } from './useAccountNames';
import { useHistoricalAccounts } from './useHistoricalAccounts';
import type { Account } from '../types';

const account = (id: string, name: string, over: Partial<Account> = {}): Account => ({
  id, name, type: 'current', balance: 0, currency: 'GBP', lastUpdated: new Date('2026-01-01'), isActive: true, ...over,
});
const OPEN = [account('open', 'Everyday')];
const CLOSED = [account('shut', 'Old Dollars', { currency: 'USD', isActive: false })];

/** A page: several askers, mounted together. */
const usePage = () => ({
  every: useHistoricalAccounts(OPEN),
  name: useAccountNames(),
  known: useKnownAccountNames(),
  currency: useAccountCurrencies(),
});

beforeEach(() => __setAppContextValue({ accounts: OPEN }));
afterEach(() => { vi.restoreAllMocks(); __resetAppContextValue(); });

describe('the closed accounts', () => {
  it('are asked for once by a page with several askers, and answer all of them', async () => {
    const ask = vi.spyOn(dataPort, 'listClosedAccounts').mockResolvedValue(CLOSED);
    const { result } = renderHook(usePage);
    await waitFor(() => expect(result.current.every.map(a => a.id)).toEqual(['open', 'shut']));
    expect(result.current.name('shut')).toBe('Old Dollars (closed)');
    expect(result.current.currency('shut')).toBe('USD');
    expect(result.current.known('nobody')).toBeUndefined();
    expect(result.current.name('nobody')).toBe('Unknown account');
    expect(ask).toHaveBeenCalledTimes(1);
  });

  it('are asked for again by the next page, so one closed since is seen', async () => {
    const ask = vi.spyOn(dataPort, 'listClosedAccounts').mockResolvedValue([]);
    const first = renderHook(usePage);
    await act(async () => { await Promise.resolve(); });
    first.unmount();
    ask.mockResolvedValue(CLOSED);
    const second = renderHook(usePage);
    await waitFor(() => expect(second.result.current.known('shut')).toBe('Old Dollars (closed)'));
    expect(ask).toHaveBeenCalledTimes(2);
  });

  it('leave the open ones standing when they cannot be read, and the next page asks afresh', async () => {
    const ask = vi.spyOn(dataPort, 'listClosedAccounts').mockRejectedValue(new Error('offline'));
    const first = renderHook(usePage);
    await waitFor(() => expect(ask).toHaveBeenCalled());
    await act(async () => { await Promise.resolve(); });
    expect(first.result.current.every).toEqual(OPEN);
    first.unmount();
    ask.mockResolvedValue(CLOSED);
    const second = renderHook(usePage);
    await waitFor(() => expect(second.result.current.every).toHaveLength(2));
  });
});
