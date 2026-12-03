/**
 * The review surface names the row a person entered from an expected item
 * when a bank row in review may be the same payment (owner, 3 Dec 2026).
 *
 * What is pinned here is the register's half: the line appears in the row
 * editor's strip on the To Review list, it asks the data layer about exactly
 * the rows in question and only while that list is open, it offers to open
 * the entered row, and a failed read shows nothing and breaks nothing. The
 * pairing rule is utils/__tests__/enteredRowHints.test.ts; the query is
 * services/__tests__/bankFedTransactionIds.test.ts.
 *
 * Every name, date and figure below is invented: this repo is public.
 */

import React from 'react';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { PreferencesProvider } from '../../contexts/PreferencesContext';
import { ToastProvider } from '../../contexts/ToastContext';
import { NotificationProvider } from '../../contexts/NotificationContext';
import { __setAppContextValue, __resetAppContextValue } from '../../test/mocks/AppContextSupabase';
import { DataService } from '../../services/api/dataService';
import AccountTransactions from '../AccountTransactions';
import type { Account, Category, Transaction } from '../../types';

const ACCOUNT: Account = {
  id: 'acc-register', name: 'Synthetic Register', type: 'current', balance: 0,
  currency: 'GBP', lastUpdated: new Date('2026-01-01'), openingBalance: 100, isActive: true,
};

const CATEGORIES: Category[] = [
  { id: 'type-expense', name: 'Expenses', type: 'expense', level: 'type', isSystem: true },
  { id: 'grp-home', name: 'Home', type: 'expense', level: 'sub', parentId: 'type-expense' },
  { id: 'det-water', name: 'Water', type: 'expense', level: 'detail', parentId: 'grp-home' },
];

/** The bank's row: arrived, not reviewed, the same money two days later. */
const BANK_ROW: Transaction = {
  id: 'txn-bank', accountId: ACCOUNT.id, amount: -42.5, type: 'expense', category: 'det-water',
  description: 'HOLLYBANK WATER 0091', date: new Date(2026, 10, 10), needsReview: true, cleared: false,
};

/** The row the person entered from an expected item, already filed. */
const ENTERED_ROW: Transaction = {
  id: 'txn-entered', accountId: ACCOUNT.id, amount: -42.5, type: 'expense', category: 'det-water',
  description: 'Hollybank Water', date: new Date(2026, 10, 8), needsReview: false, cleared: false,
  origin: 'expected', originExpectedItemId: 'item-water', originOccurrenceDate: '2026-11-08',
};

const renderRegister = () =>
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

const grid = (): HTMLElement => screen.getByRole('grid', { name: 'Synthetic Register transactions' });

const strip = (): HTMLElement => {
  const el = document.querySelector('[data-quick-edit="actions"]');
  if (!(el instanceof HTMLElement)) throw new Error('no row is being edited');
  return el;
};

const openReviewList = async (): Promise<void> => {
  renderRegister();
  await screen.findByRole('heading', { level: 1, name: 'Synthetic Register' });
  fireEvent.click(screen.getByRole('button', { name: /To Review/ }));
};

beforeEach(() => {
  localStorage.clear();
  __setAppContextValue({
    accounts: [ACCOUNT],
    transactions: [BANK_ROW, ENTERED_ROW],
    categories: CATEGORIES,
    isLoading: false,
    updateTransaction: vi.fn(async () => {}),
    getSubCategories: (parentId?: string) => CATEGORIES.filter(c => c.level === 'sub' && c.parentId === parentId),
    getDetailCategories: (parentId?: string) => CATEGORIES.filter(c => c.level === 'detail' && c.parentId === parentId),
  });
  vi.spyOn(DataService, 'listClosedAccounts').mockResolvedValue([]);
});

afterEach(() => {
  // These two only: the test setup's own window stubs must outlive the test.
  vi.mocked(DataService.listClosedAccounts).mockRestore();
  if (vi.isMockFunction(DataService.getBankFedTransactionIds)) {
    vi.mocked(DataService.getBankFedTransactionIds).mockRestore();
  }
  __resetAppContextValue();
});

describe('Account register: a bank row that may be a payment already entered', () => {
  it('names the entered row in the editor’s strip, by its day', async () => {
    const asked = vi.spyOn(DataService, 'getBankFedTransactionIds').mockResolvedValue(['txn-bank']);
    await openReviewList();

    fireEvent.click(within(grid()).getByText('HOLLYBANK WATER 0091'));

    expect(await within(strip()).findByText(
      'This may be the payment you entered on 8 November from an expected item.'
    )).toBeInTheDocument();
    // Asked once, about exactly the two rows in the pair.
    expect(asked).toHaveBeenCalledWith(['txn-bank', 'txn-entered']);
  });

  it('opens the entered row in the full editor, and changes nothing', async () => {
    vi.spyOn(DataService, 'getBankFedTransactionIds').mockResolvedValue(['txn-bank']);
    await openReviewList();
    fireEvent.click(within(grid()).getByText('HOLLYBANK WATER 0091'));

    fireEvent.click(await within(strip()).findByRole('button', { name: 'Open it' }));

    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByDisplayValue('Hollybank Water')).toBeInTheDocument();
  });

  it('says nothing when the entered row is the one the bank delivered (already adopted)', async () => {
    vi.spyOn(DataService, 'getBankFedTransactionIds').mockResolvedValue(['txn-bank', 'txn-entered']);
    await openReviewList();
    fireEvent.click(within(grid()).getByText('HOLLYBANK WATER 0091'));

    await waitFor(() => expect(DataService.getBankFedTransactionIds).toHaveBeenCalled());
    expect(screen.queryByTestId('entered-row-hint')).not.toBeInTheDocument();
  });

  it('says nothing when the row in review was not delivered by a bank', async () => {
    vi.spyOn(DataService, 'getBankFedTransactionIds').mockResolvedValue([]);
    await openReviewList();
    fireEvent.click(within(grid()).getByText('HOLLYBANK WATER 0091'));

    await waitFor(() => expect(DataService.getBankFedTransactionIds).toHaveBeenCalled());
    expect(screen.queryByTestId('entered-row-hint')).not.toBeInTheDocument();
  });

  it('shows nothing, and the editor still works, when the read fails', async () => {
    vi.spyOn(DataService, 'getBankFedTransactionIds').mockRejectedValue(new Error('offline'));
    await openReviewList();
    fireEvent.click(within(grid()).getByText('HOLLYBANK WATER 0091'));

    await waitFor(() => expect(DataService.getBankFedTransactionIds).toHaveBeenCalled());
    expect(screen.queryByTestId('entered-row-hint')).not.toBeInTheDocument();
    expect(within(strip()).getByRole('button', { name: 'Save' })).toBeEnabled();
    expect(within(strip()).getByText(/Enter accepts/)).toBeInTheDocument();
  });

  it('asks nothing while the To Review list is not open', async () => {
    const asked = vi.spyOn(DataService, 'getBankFedTransactionIds').mockResolvedValue(['txn-bank']);
    renderRegister();
    await screen.findByRole('heading', { level: 1, name: 'Synthetic Register' });

    fireEvent.click(within(grid()).getByText('HOLLYBANK WATER 0091'));

    expect(within(strip()).getByText(/Enter accepts/)).toBeInTheDocument();
    expect(asked).not.toHaveBeenCalled();
  });

  it('asks nothing when no row was entered from an expected item', async () => {
    __setAppContextValue({
      accounts: [ACCOUNT],
      transactions: [BANK_ROW, { ...ENTERED_ROW, origin: 'typed' }],
      categories: CATEGORIES,
      isLoading: false,
    });
    const asked = vi.spyOn(DataService, 'getBankFedTransactionIds').mockResolvedValue(['txn-bank']);
    await openReviewList();
    fireEvent.click(within(grid()).getByText('HOLLYBANK WATER 0091'));

    expect(within(strip()).getByText(/Enter accepts/)).toBeInTheDocument();
    expect(asked).not.toHaveBeenCalled();
  });
});
