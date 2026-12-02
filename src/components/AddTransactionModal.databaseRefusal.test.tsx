import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import AddTransactionModal from './AddTransactionModal';
import { PreferencesProvider } from '../contexts/PreferencesContext';
import { ToastProvider } from '../contexts/ToastContext';
import { __setAppContextValue, __resetAppContextValue } from '../test/mocks/AppContextSupabase';
import { handleSupabaseError } from '../services/api/supabaseClient';
import { FUTURE_DATE_MESSAGE } from '../utils/futureDate';
import type { Account, Category } from '../types';

/**
 * WHEN THE DATABASE REFUSES THE DATE, THE TOAST SAYS WHY, IN FULL.
 *
 * The form refuses a date after today itself, so the database's backstop
 * (20261202120000, `date_after_today`) is reached only past it: a clock ahead
 * of the server's, say. The refusal is mapped to the field's own sentence
 * (handleSupabaseError), and that sentence is longer than the 100 characters
 * the toast used to cut every message to "An error occurred" at. The real
 * ToastProvider is used here, because the cut happened inside it.
 *
 * Every account, payee and figure below is invented: this repo is public.
 */

const DAILY: Account = {
  id: '11111111-1111-4111-8111-111111111111', name: 'Synthetic Daily', type: 'current', balance: 400,
  currency: 'GBP', lastUpdated: new Date('2026-01-01'), isActive: true,
};

const CATEGORIES: Category[] = [
  { id: 'type-expense', name: 'Expenses', type: 'expense', level: 'type' },
  { id: 'grp-food', name: 'Food', type: 'expense', level: 'sub', parentId: 'type-expense' },
  { id: 'det-greengrocer', name: 'Greengrocer', type: 'expense', level: 'detail', parentId: 'grp-food' },
];

const addTransaction = vi.fn();

vi.mock('../hooks/useTransactionNotifications', () => ({
  useTransactionNotifications: () => ({
    addTransaction: (row: unknown) => addTransaction(row),
  }),
}));

vi.mock('./MarkdownEditor', () => ({ default: () => <div data-testid="markdown-editor" /> }));
vi.mock('./CategoryCreationModal', () => ({ default: () => null }));

beforeEach(() => {
  // What transactionService throws when the RPC comes back with the trigger's
  // refusal: the mapped sentence, as an Error.
  addTransaction.mockReset().mockRejectedValue(new Error(handleSupabaseError({
    code: 'P0001',
    message: 'date_after_today: that date is after today, and a transaction records money that has moved. Nothing was saved.',
    hint: 'Choose today or an earlier day.',
  })));
  __setAppContextValue({
    accounts: [DAILY],
    categories: CATEGORIES,
    getSubCategories: (parentId?: string) => CATEGORIES.filter(c => c.parentId === parentId),
    getDetailCategories: (parentId?: string) => CATEGORIES.filter(c => c.parentId === parentId),
  });
});

afterEach(() => {
  cleanup();
  __resetAppContextValue();
});

describe('the add form when the database refuses the date', () => {
  it('shows the sentence in full on the toast and at the date, never "An error occurred"', async () => {
    render(
      <PreferencesProvider>
        <ToastProvider>
          <AddTransactionModal isOpen onClose={vi.fn()} initialAccountId={DAILY.id} />
        </ToastProvider>
      </PreferencesProvider>
    );
    fireEvent.change(screen.getByLabelText('Transaction description'), { target: { value: 'Synthetic greengrocer' } });
    fireEvent.change(screen.getByLabelText('Transaction amount'), { target: { value: '12' } });
    fireEvent.change(screen.getByLabelText('Select transaction category'), { target: { value: 'grp-food' } });
    fireEvent.change(screen.getByLabelText('Select transaction sub-category'), { target: { value: 'det-greengrocer' } });
    fireEvent.click(screen.getByRole('button', { name: /Add Transaction/i }));

    await waitFor(() => expect(addTransaction).toHaveBeenCalledTimes(1));
    // Once on the toast, once at the date field.
    await waitFor(() => expect(screen.getAllByText(FUTURE_DATE_MESSAGE)).toHaveLength(2));
    expect(screen.queryByText(/An error occurred/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Please try again/)).not.toBeInTheDocument();
  });
});
