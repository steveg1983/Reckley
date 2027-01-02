import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { PORTABLE_PREFERENCE_KEYS, preferences, type PreferencesDocument } from '../services/preferencesService';
import * as viewChoices from '../utils/viewChoices';
import { ACCOUNT_ROW_BUTTONS, CALENDAR_NET_WORTH, HOLDINGS_SORT, WATCHLIST_VIEW } from '../utils/viewChoices';
import { useViewChoice, useViewSwitch } from './useViewChoice';

const USER = 'user-1';

/** An account's stored settings, and whether a save to them works. */
function account(values: Record<string, string>, { saves = true } = {}) {
  const store = { document: { version: 1, values } as PreferencesDocument };
  preferences.useTransport({
    read: async () => store.document,
    write: async (_userId, document) => {
      if (!saves) throw new Error('offline');
      store.document = document;
    },
  });
  return store;
}

const signIn = () => act(async () => { await preferences.attach(USER); });

beforeEach(() => {
  preferences.detach();
  window.localStorage.clear();
});
afterEach(() => {
  preferences.detach();
  preferences.useTransport(null);
  window.localStorage.clear();
});

describe('a view choice', () => {
  it('is saved with the account, and a second browser opens on it', async () => {
    const store = account({});
    const { result } = renderHook(() => useViewChoice(HOLDINGS_SORT));
    await signIn();
    act(() => result.current[1]('value'));
    await act(async () => { await preferences.flush(); });
    expect(store.document.values[HOLDINGS_SORT.key]).toBe('value');

    preferences.detach();
    window.localStorage.clear();
    const other = renderHook(() => useViewChoice(HOLDINGS_SORT));
    expect(other.result.current[0]).toBe('default');
    await signIn();
    expect(other.result.current[0]).toBe('value');
  });

  it('shows what the browser was left with, then gives it to the account and forgets it', async () => {
    window.localStorage.setItem('wt_holdings_sort', '"name-desc"');
    const store = account({});
    const { result } = renderHook(() => useViewChoice(HOLDINGS_SORT));
    expect(result.current[0]).toBe('name-desc');

    await signIn();
    await waitFor(() => expect(window.localStorage.getItem('wt_holdings_sort')).toBeNull());
    expect(result.current[0]).toBe('name-desc');
    expect(store.document.values[HOLDINGS_SORT.key]).toBe('name-desc');
  });

  it("lets the account's answer win over the browser's", async () => {
    window.localStorage.setItem('wt_watchlist_view', '"list"');
    const store = account({ [WATCHLIST_VIEW.key]: 'grid' });
    const { result } = renderHook(() => useViewChoice(WATCHLIST_VIEW));
    await signIn();
    expect(result.current[0]).toBe('grid');
    await waitFor(() => expect(window.localStorage.getItem('wt_watchlist_view')).toBeNull());
    expect(store.document.values[WATCHLIST_VIEW.key]).toBe('grid');
  });

  it('does not give the account a copy that only says the default', async () => {
    window.localStorage.setItem('wt_accounts_row_actions', 'true');
    const store = account({});
    const { result } = renderHook(() => useViewSwitch(ACCOUNT_ROW_BUTTONS));
    await signIn();
    await waitFor(() => expect(window.localStorage.getItem('wt_accounts_row_actions')).toBeNull());
    expect(result.current[0]).toBe(true);
    expect(store.document.values).not.toHaveProperty(ACCOUNT_ROW_BUTTONS.key);
  });

  it("keeps the browser's copy when the account could not be saved", async () => {
    window.localStorage.setItem('calendar-show-net-worth', 'true');
    account({}, { saves: false });
    const { result } = renderHook(() => useViewSwitch(CALENDAR_NET_WORTH));
    await signIn();
    await act(async () => { await preferences.flush(); });
    expect(result.current[0]).toBe(true);
    expect(window.localStorage.getItem('calendar-show-net-worth')).toBe('true');
  });

  it('falls back to the default over anything it does not recognise', async () => {
    window.localStorage.setItem('wt_holdings_sort', 'not json');
    account({ [HOLDINGS_SORT.key]: 'by-colour' });
    const { result } = renderHook(() => useViewChoice(HOLDINGS_SORT));
    expect(result.current[0]).toBe('default');
    await signIn();
    expect(result.current[0]).toBe('default');
  });

  it('moves every place that draws it at once', async () => {
    account({});
    const first = renderHook(() => useViewSwitch(ACCOUNT_ROW_BUTTONS));
    const second = renderHook(() => useViewSwitch(ACCOUNT_ROW_BUTTONS));
    await signIn();
    act(() => first.result.current[1](false));
    expect(second.result.current[0]).toBe(false);
  });
});

it('every view choice travels with the account and in a backup', () => {
  const all = Object.values(viewChoices);
  expect(all).toHaveLength(12);
  for (const choice of all) expect(PORTABLE_PREFERENCE_KEYS).toContain(choice.key);
});
