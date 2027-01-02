import React from 'react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { PreferencesProvider } from '../../../contexts/PreferencesContext';
import { ToastProvider } from '../../../contexts/ToastContext';
import { usePeriod } from '../../../hooks/usePeriod';
import { __resetAppContextValue, __setAppContextValue } from '../../../test/mocks/AppContextSupabase';
import SpendingByPayeeReport from '../SpendingByPayeeReport';
import type { Account, Category, Transaction } from '../../../types';

/** Every payee, category and figure here is invented. */
const PERIOD_KEY = 'test.reportsPeriod';
const ACCOUNT: Account = {
  id: 'acc-1', name: 'Synthetic Current', type: 'current', balance: 0, currency: 'GBP',
  lastUpdated: new Date(2026, 2, 31), openingBalance: 0,
};
const CATEGORIES: Category[] = [
  { id: 'type-expense', name: 'Expense', type: 'expense', level: 'type', isSystem: true },
  { id: 'cat-a', name: 'Apples', type: 'expense', level: 'detail', parentId: 'type-expense' },
  { id: 'cat-b', name: 'Bread', type: 'expense', level: 'detail', parentId: 'type-expense' },
];
const txn = (id: string, description: string, amount: number, day: number, category: string): Transaction => ({
  id, description, amount, category, date: new Date(2026, 2, day), accountId: 'acc-1', type: 'expense',
});
const TRANSACTIONS: Transaction[] = [
  txn('1', 'MIDDLE SHOP', -50, 20, 'cat-a'),
  txn('2', 'ALPHA SHOP', -10, 5, 'cat-b'),
  txn('3', 'ALPHA SHOP', -10, 6, 'cat-b'),
  txn('4', 'ZEBRA SHOP', -200, 1, 'cat-a'),
];

const Harness = (): React.JSX.Element => <SpendingByPayeeReport picker={usePeriod(PERIOD_KEY, 'this-month')} />;
const renderReport = (): ReturnType<typeof render> => render(
  <MemoryRouter><PreferencesProvider><ToastProvider><Harness /></ToastProvider></PreferencesProvider></MemoryRouter>
);
const order = (): string =>
  within(screen.getByRole('table')).getAllByRole('rowheader').slice(0, -1)
    .map(cell => (within(cell).getByRole('button').textContent ?? '').charAt(0)).join('');
const press = (name: string): void => {
  fireEvent.click(within(screen.getByRole('columnheader', { name })).getByRole('button'));
};

describe('putting the payees in order', () => {
  beforeEach(() => {
    localStorage.clear();
    localStorage.setItem(PERIOD_KEY, 'custom');
    localStorage.setItem(`${PERIOD_KEY}Explicit`, 'true');
    localStorage.setItem(`${PERIOD_KEY}CustomStart`, '2026-03-01');
    localStorage.setItem(`${PERIOD_KEY}CustomEnd`, '2026-03-31');
    __setAppContextValue({ accounts: [ACCOUNT], categories: CATEGORIES, transactions: TRANSACTIONS });
  });
  afterEach(() => __resetAppContextValue());

  it('opens on the highest total, and says so', () => {
    renderReport();
    expect(order()).toBe('ZMA');
    expect(screen.getByRole('columnheader', { name: 'Total' })).toHaveAttribute('aria-sort', 'descending');
  });

  it.each([
    ['Payee', 'AMZ', 'ZMA'],
    ['Usually filed as', 'MZA', 'AMZ'],
    ['Transactions', 'AMZ', 'MZA'],
    ['Last seen', 'MAZ', 'ZAM'],
    ['Share', 'ZMA', 'AMZ'],
  ])('%s: one press, then the other way round', (heading, first, second) => {
    renderReport();
    press(heading);
    expect(order()).toBe(first);
    press(heading);
    expect(order()).toBe(second);
  });

  it('turns Total round at the first press, being already in that order', () => {
    renderReport();
    press('Total');
    expect(order()).toBe('AMZ');
  });

  it('opens next time in the order it was left', () => {
    const first = renderReport();
    press('Payee');
    first.unmount();
    renderReport();
    expect(order()).toBe('AMZ');
  });
});
