import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { preferences } from '../services/preferencesService';
import type { PreferencesDocument } from '../services/preferences/document';
import { DISMISSED_TIPS_KEY, readDeviceDismissals, writeDeviceDismissal } from '../utils/pageTips';
import { useDismissedTips } from './useDismissedTips';

let row: PreferencesDocument | null;
let saves: boolean;
let reads: boolean;

const accountList = (): unknown => JSON.parse(row?.values[DISMISSED_TIPS_KEY] ?? 'null');
const accountHolds = (...ids: string[]): void => {
  row = { version: 1, values: { [DISMISSED_TIPS_KEY]: JSON.stringify(ids) } };
};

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

describe('dismissed page tips, kept with the account', () => {
  it('hides on this device a tip dismissed on another', async () => {
    accountHolds('budget-intro');
    const { result } = renderHook(() => useDismissedTips());
    await act(async () => { await preferences.attach('user-1'); });
    expect(result.current.dismissed).toEqual(['budget-intro']);
  });

  it('saves a dismissal to the account, beside those already there', async () => {
    accountHolds('budget-intro');
    await preferences.attach('user-1');
    const { result } = renderHook(() => useDismissedTips());
    act(() => result.current.dismiss('calendar-intro'));
    await act(async () => { await preferences.flush(); });
    expect(accountList()).toEqual(['budget-intro', 'calendar-intro']);
    expect(readDeviceDismissals()).toEqual([]);
  });

  it('adds what this browser had to the account, then clears the browser\'s copy', async () => {
    accountHolds('budget-intro');
    writeDeviceDismissal('import-intro');
    await preferences.attach('user-1');
    const { result } = renderHook(() => useDismissedTips());
    expect(result.current.dismissed).toEqual(['budget-intro', 'import-intro']);
    await waitFor(() => expect(readDeviceDismissals()).toEqual([]));
    expect(accountList()).toEqual(['budget-intro', 'import-intro']);
  });

  it('keeps the browser\'s copy when the account could not be saved', async () => {
    saves = false;
    writeDeviceDismissal('import-intro');
    await preferences.attach('user-1');
    const { result } = renderHook(() => useDismissedTips());
    await act(async () => { await preferences.flush(); });
    expect(result.current.dismissed).toEqual(['import-intro']);
    expect(readDeviceDismissals()).toEqual(['import-intro']);
  });

  it('does not replace the account\'s list with one made before it was read', async () => {
    accountHolds('budget-intro');
    reads = false;
    await preferences.attach('user-1');
    const first = renderHook(() => useDismissedTips());
    act(() => first.result.current.dismiss('calendar-intro'));
    expect(first.result.current.dismissed).toEqual(['calendar-intro']);
    first.unmount();

    reads = true;
    preferences.detach();
    await preferences.attach('user-1');
    renderHook(() => useDismissedTips());
    await waitFor(() => expect(readDeviceDismissals()).toEqual([]));
    expect(accountList()).toEqual(['budget-intro', 'calendar-intro']);
  });

  it('shows them all again, and says how many had been hidden', async () => {
    accountHolds('budget-intro', 'calendar-intro');
    await preferences.attach('user-1');
    const { result } = renderHook(() => useDismissedTips());
    let shown = 0;
    act(() => { shown = result.current.showAll(); });
    expect(shown).toBe(2);
    expect(result.current.dismissed).toEqual([]);
    await act(async () => { await preferences.flush(); });
    expect(accountList()).toBeNull();
  });
});
