import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { preferences } from '../services/preferencesService';
import type { PreferencesDocument } from '../services/preferences/document';
import { WATCHLIST_KEY } from '../utils/watchlistPositions';
import { DEVICE_WATCHLIST_KEY, useWatchlist } from './useWatchlist';

/** The account's row, held here so a second "device" can read what the first wrote. */
let row: PreferencesDocument | null;
let saves: boolean;
let reads: boolean;

const accountList = (): unknown => JSON.parse(row?.values[WATCHLIST_KEY] ?? 'null');
const deviceHolds = (symbols: unknown): void =>
  window.localStorage.setItem(DEVICE_WATCHLIST_KEY, JSON.stringify(symbols));

beforeEach(() => {
  window.localStorage.clear();
  row = { version: 1, values: {} };
  saves = true;
  reads = true;
  preferences.useTransport({
    read: vi.fn(async () => {
      if (!reads) throw new Error('offline');
      return row;
    }),
    write: vi.fn(async (_user, document) => {
      if (!saves) throw new Error('offline');
      row = document;
    }),
  });
});

afterEach(() => {
  preferences.detach();
  preferences.useTransport(null);
});

describe('the watchlist kept with the account', () => {
  it('shows on a device that never held one', async () => {
    row = { version: 1, values: { [WATCHLIST_KEY]: '[{"symbol":"SHEL.L"}]' } };
    await preferences.attach('user-1');
    const { result } = renderHook(() => useWatchlist());
    expect(result.current[0]).toEqual([{ symbol: 'SHEL.L' }]);
  });

  it('adds this browser\'s old list to the account\'s, loses neither, then clears the old copy', async () => {
    row = { version: 1, values: { [WATCHLIST_KEY]: '[{"symbol":"SHEL.L"},{"symbol":"BP.L"}]' } };
    deviceHolds(['VOD.L', { symbol: 'BP.L', shares: '10', startPrice: '4.50' }]);
    await preferences.attach('user-1');
    const { result } = renderHook(() => useWatchlist());

    const all = [{ symbol: 'SHEL.L' }, { symbol: 'BP.L', shares: '10', startPrice: '4.50' }, { symbol: 'VOD.L' }];
    expect(result.current[0]).toEqual(all);
    await waitFor(() => expect(window.localStorage.getItem(DEVICE_WATCHLIST_KEY)).toBeNull());
    expect(accountList()).toEqual(all);
  });

  it('keeps the old copy when the account could not be saved', async () => {
    saves = false;
    deviceHolds(['VOD.L']);
    await preferences.attach('user-1');
    const { result } = renderHook(() => useWatchlist());
    await act(async () => { await preferences.flush(); });
    expect(result.current[0]).toEqual([{ symbol: 'VOD.L' }]);
    expect(window.localStorage.getItem(DEVICE_WATCHLIST_KEY)).not.toBeNull();
  });

  it('keeps a share added while the account could not be read, and adds it next time', async () => {
    row = { version: 1, values: { [WATCHLIST_KEY]: '[{"symbol":"SHEL.L"}]' } };
    reads = false;
    await preferences.attach('user-1');
    const first = renderHook(() => useWatchlist());
    act(() => first.result.current[1]([{ symbol: 'VOD.L' }]));
    expect(first.result.current[0]).toEqual([{ symbol: 'VOD.L' }]);
    expect(accountList()).toEqual([{ symbol: 'SHEL.L' }]);
    first.unmount();

    reads = true;
    preferences.detach();
    await preferences.attach('user-1');
    const second = renderHook(() => useWatchlist());
    expect(second.result.current[0]).toEqual([{ symbol: 'SHEL.L' }, { symbol: 'VOD.L' }]);
    await waitFor(() => expect(accountList()).toEqual([{ symbol: 'SHEL.L' }, { symbol: 'VOD.L' }]));
  });

  it('lets a share be taken off for good', async () => {
    deviceHolds(['VOD.L', 'BP.L']);
    await preferences.attach('user-1');
    const { result, unmount } = renderHook(() => useWatchlist());
    await waitFor(() => expect(window.localStorage.getItem(DEVICE_WATCHLIST_KEY)).toBeNull());
    act(() => result.current[1]([{ symbol: 'BP.L' }]));
    await act(async () => { await preferences.flush(); });
    unmount();
    expect(renderHook(() => useWatchlist()).result.current[0]).toEqual([{ symbol: 'BP.L' }]);
    expect(accountList()).toEqual([{ symbol: 'BP.L' }]);
  });
});
