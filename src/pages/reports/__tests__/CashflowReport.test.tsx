import React from 'react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { PreferencesProvider } from '../../../contexts/PreferencesContext';
import { ToastProvider } from '../../../contexts/ToastContext';
import { usePeriod } from '../../../hooks/usePeriod';
import { __resetAppContextValue, __setAppContextValue } from '../../../test/mocks/AppContextSupabase';
import type { Account, Category, Transaction } from '../../../types';
import CashflowReport from '../CashflowReport';

/** The screen over utils/cashflow, whose own tests hold the rule. All invented, and before the day the suite is held at (20 Jan 2025). */
const account = (id: string, name: string, type: Account['type'], openingBalance = 0): Account => ({
  id, name, type, balance: 0, currency: 'GBP', lastUpdated: new Date(2024, 0, 1), openingBalance, openingBalanceDate: new Date(2024, 0, 1),
});
const ACCOUNTS = [account('cur', 'Everyday', 'current', 1000), account('sav', 'Rainy Day', 'savings'), account('biz', 'Shop Loan', 'loan')];
const transferTo = (id: string, name: string): Category => ({ id: `to-${id}`, name, type: 'both', level: 'detail', isTransferCategory: true, accountId: id });
const CATEGORIES: Category[] = [
  { id: 'pay', name: 'Salary', type: 'income', level: 'detail' },
  transferTo('sav', 'To Rainy Day'), transferTo('biz', 'To Shop Loan'), transferTo('cur', 'To Everyday'),
];
const row = (id: string, month: number, accountId: string, amount: number, category: string): Transaction => ({
  id, date: new Date(2024, month, 10), amount, description: `row ${id}`, category, accountId,
  type: category === 'pay' ? 'income' : 'transfer',
});
const TRANSACTIONS = [
  row('a', 0, 'cur', 2000, 'pay'), row('b', 1, 'cur', -300, 'to-biz'),
  row('c', 1, 'cur', -500, 'to-sav'), row('d', 1, 'sav', 500, 'to-cur'),
];

const Harness = (): React.JSX.Element => {
  const picker = usePeriod('test.cashflowPeriod', 'all');
  return <CashflowReport picker={picker} />;
};
const show = (): void => {
  render(
    <MemoryRouter><PreferencesProvider><ToastProvider><Harness /></ToastProvider></PreferencesProvider></MemoryRouter>
  );
};
const summary = (): HTMLElement => screen.getByRole('region', { name: 'Cash at the start and the end' });

describe('the Cashflow report', () => {
  beforeEach(() => {
    localStorage.clear();
    __setAppContextValue({ accounts: ACCOUNTS, categories: CATEGORIES, transactions: TRANSACTIONS });
  });
  afterEach(() => { __resetAppContextValue(); });

  it('says what came in, what went out and what is left, and leaves savings transfers out', () => {
    show();
    expect(summary()).toHaveTextContent('Cash in+£2,000.00');
    expect(summary()).toHaveTextContent('Cash out(£300.00)');
    expect(summary()).toHaveTextContent('Cash at the end£2,700.00');
    expect(screen.getByRole('rowheader', { name: 'Shop Loan' })).toBeInTheDocument();
    expect(screen.queryByRole('rowheader', { name: 'Rainy Day' })).not.toBeInTheDocument();
    expect(screen.queryByText('Not accounted for')).not.toBeInTheDocument();
  });

  it('opens the payments behind a figure', async () => {
    show();
    fireEvent.click(screen.getByRole('button', { name: /^Shop Loan: / }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('row b')).toBeInTheDocument();
    expect(within(dialog).queryByText('row c')).not.toBeInTheDocument();
  });

  it('can leave an account out, and go back to the usual ones', () => {
    show();
    fireEvent.click(screen.getByRole('button', { name: /Account filter/ }));
    expect(screen.getByRole('checkbox', { name: 'Shop Loan' })).not.toBeChecked();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Rainy Day' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    // Savings is now outside the edge, so money sent there is cash out.
    expect(summary()).toHaveTextContent('Cash out(£800.00)');

    fireEvent.click(screen.getByRole('button', { name: 'Back to current and savings accounts' }));
    expect(summary()).toHaveTextContent('Cash out(£300.00)');
  });

  it('leaves transfers out for what was spent, says so, and keeps the cash as it is', () => {
    show();
    fireEvent.click(within(summary()).getByRole('checkbox', { name: 'Count Transfers to your other accounts' }));
    expect(summary()).toHaveTextContent('Cash out£0.00');
    expect(summary()).toHaveTextContent('Cash out you have left out(£300.00)');
    expect(summary()).toHaveTextContent('Cash at the end£2,700.00');
    expect(screen.getByRole('button', { name: 'Shop Loan: (£300.00), left out. Show the payments' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Count everything' }));
    expect(summary()).toHaveTextContent('Cash out(£300.00)');
    expect(summary()).not.toHaveTextContent('left out');
  });

  it('can count one account when the rest of its kind is left out, and remembers it', () => {
    __setAppContextValue({
      accounts: [...ACCOUNTS, account('car', 'Car Loan', 'loan')],
      categories: [...CATEGORIES, transferTo('car', 'To Car Loan')],
      transactions: [...TRANSACTIONS, row('e', 2, 'cur', -40, 'to-car')],
    });
    show();
    const all = (): HTMLInputElement => within(summary()).getByRole('checkbox', { name: 'Count Transfers to your other accounts' });
    fireEvent.click(all());
    fireEvent.click(screen.getByRole('checkbox', { name: 'Count Car Loan' }));
    expect(summary()).toHaveTextContent('Cash out(£40.00)');
    expect(all().indeterminate).toBe(true);

    cleanup();
    show();
    expect(summary()).toHaveTextContent('Cash out(£40.00)');
    expect(screen.getByRole('checkbox', { name: 'Count Shop Loan' })).not.toBeChecked();
  });
});
