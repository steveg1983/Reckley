/**
 * The register's row editor and a date after today (owner, 1 to 2 Dec 2026).
 *
 * The same rule as the full editor: a date SET or MOVED to after today is
 * refused and nothing is written, while a row that already carries one, from
 * before the rule, can still be saved with its date untouched. "Today" is the
 * real clock, so the future dates are in 2099.
 *
 * Every name and figure below is invented: this repo is public.
 */

import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import {
  QuickEditRowProvider,
  QuickEditFieldCell,
  QuickEditActionStrip,
  type QuickEditRowProviderProps,
} from './QuickEditRow';
import { FUTURE_DATE_MESSAGE } from '../utils/futureDate';
import type { Transaction } from '../types';

const mocks = vi.hoisted(() => ({
  updateTransaction: vi.fn(async () => {}),
  showError: vi.fn(),
}));

const row = (date: Date): Transaction => ({
  id: 'txn-row',
  date,
  description: 'Synthetic Ironmonger',
  amount: -12.34,
  type: 'expense',
  accountId: 'acc-a',
  category: 'det-x',
  categoryConfirmed: true,
  cleared: false,
});

vi.mock('../contexts/AppContextSupabase', () => ({
  useApp: () => ({
    transactions: [],
    accounts: [
      { id: 'acc-a', name: 'Current Account', type: 'checking', balance: 100, currency: 'GBP' },
    ],
    categories: [
      { id: 'type-expense', name: 'Expenses', type: 'expense', level: 'type' },
      { id: 'sub-x', name: 'Bills', type: 'expense', level: 'sub', parentId: 'type-expense' },
      { id: 'det-x', name: 'Council Tax', type: 'expense', level: 'detail', parentId: 'sub-x' },
    ],
    getSubCategories: () => [],
    getDetailCategories: () => [],
    updateTransaction: mocks.updateTransaction,
    confirmTransactionCategories: vi.fn(async () => 1),
    applyCategoryToUncategorized: vi.fn(async () => 0),
    linkTransferPair: vi.fn(),
    createTransferCounterpart: vi.fn(),
  }),
}));

vi.mock('../contexts/ToastContext', () => ({
  useToast: () => ({
    showToast: vi.fn(),
    showSuccess: vi.fn(),
    showError: mocks.showError,
    showWarning: vi.fn(),
    showInfo: vi.fn(),
    dismissToast: vi.fn(),
  }),
}));

vi.mock('../hooks/useCurrencyDecimal', () => ({
  useCurrencyDecimal: () => ({ formatCurrency: (n: number) => `£${Number(n).toFixed(2)}` }),
}));

function RowEditor(props: Omit<QuickEditRowProviderProps, 'children'>): React.JSX.Element {
  return (
    <QuickEditRowProvider {...props}>
      <div role="row">
        <div role="gridcell"><QuickEditFieldCell field="date" /></div>
        <div role="gridcell"><QuickEditFieldCell field="description" /></div>
        <div role="gridcell"><QuickEditFieldCell field="notes" /></div>
      </div>
      <div role="row">
        <div role="gridcell"><QuickEditActionStrip /></div>
      </div>
    </QuickEditRowProvider>
  );
}

const dateField = (): HTMLElement => screen.getByRole('textbox', { name: 'Transaction date' });
const notes = (): HTMLElement => screen.getByRole('textbox', { name: 'Transaction notes' });
const save = (): void => {
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
};

describe('The register row editor: no transaction after today', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('refuses a date moved to after today and writes nothing', async () => {
    render(<RowEditor transaction={row(new Date('2026-06-10'))} onDismiss={vi.fn()} />);
    fireEvent.change(dateField(), { target: { value: '01/03/2099' } });

    save();

    await waitFor(() => expect(mocks.showError).toHaveBeenCalledWith(FUTURE_DATE_MESSAGE));
    expect(mocks.updateTransaction).not.toHaveBeenCalled();
  });

  it('still saves a row already dated after today, keeping its date', async () => {
    render(<RowEditor transaction={row(new Date('2099-03-01'))} onDismiss={vi.fn()} />);
    fireEvent.change(notes(), { target: { value: 'Synthetic note' } });

    save();

    await waitFor(() => expect(mocks.updateTransaction).toHaveBeenCalledTimes(1));
    const [, updates] = mocks.updateTransaction.mock.calls[0] as unknown as [string, { date: Date; notes: string }];
    expect(updates.notes).toBe('Synthetic note');
    expect(updates.date.toISOString().slice(0, 10)).toBe('2099-03-01');
    expect(mocks.showError).not.toHaveBeenCalled();
  });
});
