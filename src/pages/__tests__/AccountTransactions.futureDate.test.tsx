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
import { EXPECTED_DATE_NOTE } from '../../utils/expectedDraft';
import type { Account, Category } from '../../types';

/**
 * The register's Quick Add and the date (owner, 1 to 2 Dec 2026).
 *
 *   * A transaction records money that has moved, so the bar never writes one
 *     dated after today: such a date makes it save an EXPECTED item instead
 *     (owner, 2 Dec 2026, "the date decides"), said under the bar before
 *     anything is saved.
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
const createExpectedItem = vi.fn(async (draft: object) => ({ id: 'expected-new', ...draft }));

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
  createExpectedItem.mockClear();
  __setAppContextValue({
    createExpectedItem,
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
  it('a later day says it will be saved as expected, offers Repeats, and saves no transaction', async () => {
    renderRegister();
    await screen.findByRole('heading', { level: 1, name: 'Synthetic Register' });

    fireEvent.change(dateBox(), { target: { value: '01/03/2099' } });
    expect(within(addBar()).getByTestId('quick-add-expected-note')).toHaveTextContent(EXPECTED_DATE_NOTE);
    expect(within(addBar()).queryByText(FUTURE_DATE_MESSAGE)).not.toBeInTheDocument();
    expect(dateBox()).not.toHaveAttribute('aria-invalid');

    fireEvent.change(within(addBar()).getByLabelText('Description'), { target: { value: 'Synthetic Bakery' } });
    fireEvent.change(within(addBar()).getByLabelText('Amount'), { target: { value: '4.20' } });
    fireEvent.change(within(addBar()).getByLabelText('Repeats'), { target: { value: 'weekly' } });
    fireEvent.click(within(addBar()).getByRole('button', { name: 'Save as expected' }));

    await vi.waitFor(() => expect(createExpectedItem).toHaveBeenCalledTimes(1));
    expect(createExpectedItem).toHaveBeenCalledWith({
      accountId: ACCOUNT.id,
      counterpartAccountId: null,
      description: 'Synthetic Bakery',
      amountMinor: 420,
      direction: 'out',
      categoryId: null,
      firstDate: '2099-03-01',
      repeats: 'weekly',
      endsOn: null,
    });
    expect(addTransaction).not.toHaveBeenCalled();
  });

  it('today is a transaction: no note, no Repeats', async () => {
    renderRegister();
    await screen.findByRole('heading', { level: 1, name: 'Synthetic Register' });
    expect(within(addBar()).queryByTestId('quick-add-expected-note')).not.toBeInTheDocument();
    expect(within(addBar()).queryByLabelText('Repeats')).not.toBeInTheDocument();
    expect(within(addBar()).getByRole('button', { name: 'Add' })).toBeInTheDocument();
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
