/**
 * The register on an iPad held sideways: an empty Tags column gives its room
 * to the names, and comes back once a payment in the account has a tag.
 * Every name and figure here is invented.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { PreferencesProvider } from '../../contexts/PreferencesContext';
import { ToastProvider } from '../../contexts/ToastContext';
import { NotificationProvider } from '../../contexts/NotificationContext';
import { __resetAppContextValue, __setAppContextValue } from '../../test/mocks/AppContextSupabase';
import { DataService } from '../../services/api/dataService';
import { NARROW_REGISTER_QUERY } from '../../utils/registerNarrowColumns';
import AccountTransactions from '../AccountTransactions';
import type { Account, Transaction } from '../../types';

const ACCOUNT: Account = {
  id: 'acc-narrow', name: 'Synthetic Narrow', type: 'current', balance: 60, currency: 'GBP',
  lastUpdated: new Date('2026-01-01'), openingBalance: 100, isActive: true,
};
const payment = (tags?: string[]): Transaction => ({
  id: 'n-1', accountId: ACCOUNT.id, date: new Date(Date.UTC(2024, 0, 9)), description: 'Halberd Ironmongers',
  amount: -40, type: 'expense', category: '', cleared: false, tags,
});

const realMatchMedia = window.matchMedia;
const windowIs = (narrow: boolean): void => {
  window.matchMedia = query => ({ ...realMatchMedia(query), matches: narrow && query === NARROW_REGISTER_QUERY });
};

const show = async (transaction: Transaction): Promise<string[]> => {
  __setAppContextValue({
    accounts: [ACCOUNT], transactions: [transaction], categories: [], isLoading: false,
    getSubCategories: () => [], getDetailCategories: () => [],
  });
  render(
    <MemoryRouter initialEntries={[`/accounts/${ACCOUNT.id}`]}>
      <PreferencesProvider><ToastProvider><NotificationProvider>
        <Routes><Route path="/accounts/:accountId" element={<AccountTransactions />} /></Routes>
      </NotificationProvider></ToastProvider></PreferencesProvider>
    </MemoryRouter>
  );
  await screen.findByRole('heading', { level: 1, name: ACCOUNT.name });
  return screen.getAllByRole('columnheader').map(cell => (cell.textContent ?? '').replace(/[↑↓]/g, ''));
};

beforeEach(() => {
  localStorage.clear();
  vi.spyOn(DataService, 'listClosedAccounts').mockResolvedValue([]);
});
afterEach(() => {
  __resetAppContextValue();
  window.matchMedia = realMatchMedia;
});

describe('the register in a window barely wide enough for it', () => {
  it('leaves out a Tags column nothing in the account uses, and the View menu says why', async () => {
    windowIs(true);
    expect(await show(payment())).toEqual(['Date', 'C/R', 'Description', 'Category', 'Payment', 'Deposit', 'Balance']);
    fireEvent.click(screen.getByRole('button', { name: /^View/ }));
    expect(screen.getByText('(none in this account)')).toBeInTheDocument();
  });

  it('shows Tags once a payment has one', async () => {
    windowIs(true);
    expect(await show(payment(['holiday']))).toContain('Tags');
  });

  it('changes nothing in a wider window', async () => {
    windowIs(false);
    expect(await show(payment())).toContain('Tags');
  });
});
