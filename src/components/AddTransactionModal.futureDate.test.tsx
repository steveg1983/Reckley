import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import AddTransactionModal from './AddTransactionModal';
import { PreferencesProvider } from '../contexts/PreferencesContext';
import { __setAppContextValue, __resetAppContextValue } from '../test/mocks/AppContextSupabase';
import { FUTURE_DATE_MESSAGE } from '../utils/futureDate';
import type { Account, Category } from '../types';

/**
 * THE ADD FORM REFUSES A DATE AFTER TODAY (owner, 1 to 2 Dec 2026).
 *
 * A transaction records money that has moved. The form says so at the date
 * field the moment such a day is chosen, and Add writes nothing. And its
 * default is the person's own day, not the UTC one.
 *
 * Every account, payee and figure below is invented: this repo is public.
 */

const DAILY_ID = '11111111-1111-4111-8111-111111111111';

const DAILY: Account = {
  id: DAILY_ID, name: 'Synthetic Daily', type: 'current', balance: 400,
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

vi.mock('../contexts/ToastContext', () => ({
  useToast: () => ({
    showToast: vi.fn(),
    showSuccess: vi.fn(),
    showError: vi.fn(),
    showWarning: vi.fn(),
    showInfo: vi.fn(),
    dismissToast: vi.fn(),
  }),
}));

vi.mock('./MarkdownEditor', () => ({ default: () => <div data-testid="markdown-editor" /> }));
vi.mock('./CategoryCreationModal', () => ({ default: () => null }));

const openModal = (): void => {
  render(
    <PreferencesProvider>
      <AddTransactionModal isOpen onClose={vi.fn()} initialAccountId={DAILY.id} />
    </PreferencesProvider>
  );
};

const dateField = (): HTMLInputElement => screen.getByLabelText<HTMLInputElement>('Transaction date');

const fillDraft = (): void => {
  fireEvent.change(screen.getByLabelText('Transaction description'), {
    target: { value: 'Synthetic greengrocer' },
  });
  fireEvent.change(screen.getByLabelText('Transaction amount'), { target: { value: '12' } });
  fireEvent.change(screen.getByLabelText('Select transaction category'), {
    target: { value: 'grp-food' },
  });
  fireEvent.change(screen.getByLabelText('Select transaction sub-category'), {
    target: { value: 'det-greengrocer' },
  });
};

beforeEach(() => {
  addTransaction.mockReset().mockResolvedValue({ id: 'txn-created' });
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
  vi.useRealTimers();
});

describe('the add form and a date after today', () => {
  it('says why at the field as soon as such a date is typed, and Add writes nothing', async () => {
    openModal();
    fillDraft();
    fireEvent.change(dateField(), { target: { value: '01/03/2099' } });

    expect(screen.getByText(FUTURE_DATE_MESSAGE)).toBeInTheDocument();
    expect(dateField()).toHaveAttribute('aria-invalid', 'true');

    fireEvent.click(screen.getByRole('button', { name: /Add Transaction/i }));

    // The refusal is the validation layer's too, not only the field's.
    await waitFor(() => expect(screen.getByText(FUTURE_DATE_MESSAGE)).toBeInTheDocument());
    expect(addTransaction).not.toHaveBeenCalled();
  });

  it('adds a transaction dated today', async () => {
    openModal();
    fillDraft();
    fireEvent.click(screen.getByRole('button', { name: /Add Transaction/i }));

    await waitFor(() => expect(addTransaction).toHaveBeenCalledTimes(1));
    expect(screen.queryByText(FUTURE_DATE_MESSAGE)).not.toBeInTheDocument();
  });

  it('opens on the local day, not the UTC day', () => {
    const originalTz = process.env.TZ;
    process.env.TZ = 'Europe/London';
    try {
      // 23:30 UTC on 30 June is 00:30 on 1 July in British Summer Time.
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(new Date(Date.UTC(2026, 5, 30, 23, 30)));
      openModal();
      expect(dateField().value).toBe('01/07/2026');
    } finally {
      process.env.TZ = originalTz;
    }
  });
});
