import React from 'react';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, fireEvent, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { PreferencesProvider } from '../../contexts/PreferencesContext';
import { ToastProvider } from '../../contexts/ToastContext';
import { NotificationProvider } from '../../contexts/NotificationContext';
import { __setAppContextValue, __resetAppContextValue } from '../../test/mocks/AppContextSupabase';
import { DataService } from '../../services/api/dataService';
import AccountTransactions from '../AccountTransactions';
import { FUTURE_DATE_MESSAGE } from '../../utils/futureDate';
import type { Account, Category } from '../../types';

/**
 * The register's Quick Add and the date (owner, 1 to 2 Dec 2026).
 *
 *   * A transaction records money that has moved, so the bar refuses a date
 *     after today, at the Date box, and + Add writes nothing.
 *   * The bar opens on the person's own day. It used to open on
 *     toISOString()'s UTC day, which in British Summer Time is yesterday from
 *     midnight until one in the morning.
 *
 * Every payee, category and figure below is invented: this repo is public.
 */

const ACCOUNT: Account = {
  id: 'acc-register', name: 'Synthetic Register', type: 'current', balance: 0,
  currency: 'GBP', lastUpdated: new Date('2026-01-01'), openingBalance: 100, isActive: true,
};

const CATEGORIES: Category[] = [
  { id: 'type-expense', name: 'Expenses', type: 'expense', level: 'type', isSystem: true },
  { id: 'grp-food', name: 'Food', type: 'expense', level: 'sub', parentId: 'type-expense' },
  { id: 'det-groceries', name: 'Groceries', type: 'expense', level: 'detail', parentId: 'grp-food' },
];

const addTransaction = vi.fn().mockResolvedValue({ id: 'txn-new' });

const renderRegister = (): void => {
  render(
    <MemoryRouter initialEntries={[`/accounts/${ACCOUNT.id}`]}>
      <PreferencesProvider>
        <ToastProvider>
          <NotificationProvider>
            <Routes>
              <Route path="/accounts/:accountId" element={<AccountTransactions />} />
            </Routes>
          </NotificationProvider>
        </ToastProvider>
      </PreferencesProvider>
    </MemoryRouter>
  );
};

const addBar = (): HTMLElement => screen.getByRole('form', { name: 'Quick Add Transaction' });
const dateBox = (): HTMLInputElement => within(addBar()).getByLabelText<HTMLInputElement>('Date');

const originalTz = process.env.TZ;

beforeEach(() => {
  localStorage.clear();
  addTransaction.mockClear();
  __setAppContextValue({
    accounts: [ACCOUNT],
    transactions: [],
    categories: CATEGORIES,
    isLoading: false,
    addTransaction,
    getSubCategories: (parentId?: string) => CATEGORIES.filter(c => c.level === 'sub' && c.parentId === parentId),
    getDetailCategories: (parentId?: string) => CATEGORIES.filter(c => c.level === 'detail' && c.parentId === parentId),
  });
  vi.spyOn(DataService, 'listClosedAccounts').mockResolvedValue([]);
});

afterEach(() => {
  vi.useRealTimers();
  process.env.TZ = originalTz;
  vi.mocked(DataService.listClosedAccounts).mockRestore();
  __resetAppContextValue();
});

describe('Quick Add: no transaction after today', () => {
  it('says why at the Date box as soon as a later day is typed, and + Add writes nothing', async () => {
    renderRegister();
    await screen.findByRole('heading', { level: 1, name: 'Synthetic Register' });

    fireEvent.change(dateBox(), { target: { value: '01/03/2099' } });
    expect(within(addBar()).getByRole('alert')).toHaveTextContent(FUTURE_DATE_MESSAGE);
    expect(dateBox()).toHaveAttribute('aria-invalid', 'true');

    fireEvent.change(within(addBar()).getByLabelText('Description'), { target: { value: 'Synthetic Bakery' } });
    fireEvent.change(within(addBar()).getByLabelText('Amount'), { target: { value: '4.20' } });
    fireEvent.click(within(addBar()).getByRole('button', { name: 'Add' }));

    expect(await within(addBar()).findByRole('alert')).toHaveTextContent(FUTURE_DATE_MESSAGE);
    expect(addTransaction).not.toHaveBeenCalled();
  });

  it('opens on the local day when the UTC day is still yesterday', async () => {
    process.env.TZ = 'Europe/London';
    // 23:30 UTC on 30 June is 00:30 on 1 July in British Summer Time.
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(Date.UTC(2026, 5, 30, 23, 30)));

    renderRegister();
    await screen.findByRole('heading', { level: 1, name: 'Synthetic Register' });

    expect(dateBox().value).toBe('01/07/2026');
  });
});
