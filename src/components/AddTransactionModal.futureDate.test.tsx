import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import AddTransactionModal from './AddTransactionModal';
import { PreferencesProvider } from '../contexts/PreferencesContext';
import { __setAppContextValue, __resetAppContextValue } from '../test/mocks/AppContextSupabase';
import { FUTURE_DATE_MESSAGE } from '../utils/futureDate';
import type { Account, Category } from '../types';

/**
 * THE DATE DECIDES (owner, 1 to 2 Dec 2026).
 *
 * A transaction records money that has moved, so the add form never writes
 * one dated after today. Since 2 Dec such a date makes the form save an
 * EXPECTED item instead, and the form says so the moment the date is chosen,
 * before anything is saved. And its default is the person's own day, not the
 * UTC one.
 *
 * Every account, payee and figure below is invented: this repo is public.
 */

const DAILY_ID = '11111111-1111-4111-8111-111111111111';

const DAILY: Account = {
  id: DAILY_ID, name: 'Synthetic Daily', type: 'current', balance: 400,
  currency: 'GBP', lastUpdated: new Date('2026-01-01'), isActive: true,
};

const CATEGORIES: Category[] = [
  { id: '2f4b1c1e-0000-4000-8000-000000000001', name: 'Expenses', type: 'expense', level: 'type' },
  { id: 'grp-food', name: 'Food', type: 'expense', level: 'sub', parentId: '2f4b1c1e-0000-4000-8000-000000000001' },
  { id: 'det-greengrocer', name: 'Greengrocer', type: 'expense', level: 'detail', parentId: 'grp-food' },
];

const addTransaction = vi.fn();
const createExpectedItem = vi.fn();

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

/** The one category picker: open it, then choose by name. */
const chooseCategory = (name: string): void => {
  fireEvent.click(screen.getByRole('combobox', { name: 'Select transaction category' }));
  fireEvent.click(screen.getByRole('option', { name }));
};

const fillDraft = (): void => {
  fireEvent.change(screen.getByLabelText('Transaction description'), {
    target: { value: 'Synthetic greengrocer' },
  });
  fireEvent.change(screen.getByLabelText('Transaction amount'), { target: { value: '12' } });
  chooseCategory('Greengrocer');
};

beforeEach(() => {
  addTransaction.mockReset().mockResolvedValue({ id: 'txn-created' });
  createExpectedItem.mockReset().mockImplementation(async (draft: object) => ({ id: 'expected-created', ...draft }));
  __setAppContextValue({
    addTransaction,
    createExpectedItem,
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
  it('says before saving that a later date makes it expected, then saves an expected item and no transaction', async () => {
    openModal();
    fillDraft();
    fireEvent.change(dateField(), { target: { value: '01/03/2099' } });

    expect(screen.getByTestId('expected-date-note')).toHaveTextContent(
      'This is after today, so it will be saved as expected, not as a transaction.'
    );
    expect(screen.queryByText(FUTURE_DATE_MESSAGE)).not.toBeInTheDocument();
    expect(dateField()).not.toHaveAttribute('aria-invalid');

    // The form gains Repeats, and an end date once something repeats.
    fireEvent.change(screen.getByLabelText('Repeats'), { target: { value: 'monthly' } });
    fireEvent.change(screen.getByLabelText('Ends (optional)'), { target: { value: '01/12/2099' } });

    fireEvent.click(screen.getByRole('button', { name: 'Save as expected' }));

    await waitFor(() => expect(createExpectedItem).toHaveBeenCalledTimes(1));
    expect(createExpectedItem).toHaveBeenCalledWith({
      accountId: DAILY_ID,
      counterpartAccountId: null,
      description: 'Synthetic greengrocer',
      amountMinor: 1200,
      direction: 'out',
      categoryId: 'det-greengrocer',
      firstDate: '2099-03-01',
      repeats: 'monthly',
      endsOn: '2099-12-01',
    });
    expect(addTransaction).not.toHaveBeenCalled();
  });

  it('a transfer to another currency asks about how much arrives, then saves both figures and no transaction', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => ({ rates: { GBP: 1, USD: 1.25 } }) })));
    const dollars: Account = { ...DAILY, id: '22222222-2222-4222-8222-222222222222', name: 'Synthetic Dollars', currency: 'USD' };
    __setAppContextValue({
      addTransaction,
      createExpectedItem,
      accounts: [DAILY, dollars],
      categories: CATEGORIES,
      getSubCategories: () => [],
      getDetailCategories: () => [],
    });
    openModal();
    fireEvent.click(screen.getByRole('button', { name: 'Select transfer transaction type' }));
    fireEvent.change(screen.getByLabelText('Transaction description'), { target: { value: 'Holiday money' } });
    fireEvent.change(screen.getByLabelText('Transaction amount'), { target: { value: '12' } });
    fireEvent.click(screen.getByRole('combobox', { name: 'Select the account to transfer to' }));
    fireEvent.click(screen.getByText(/^Synthetic Dollars/));
    fireEvent.change(dateField(), { target: { value: '01/03/2099' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save as expected' }));

    const arrives = await screen.findByLabelText('Amount arriving in Synthetic Dollars, in USD');
    expect(createExpectedItem).not.toHaveBeenCalled();
    fireEvent.change(arrives, { target: { value: '15.40' } });
    const buttons = screen.getAllByRole('button', { name: 'Save as expected' });
    fireEvent.click(buttons[buttons.length - 1]);

    await waitFor(() => expect(createExpectedItem).toHaveBeenCalledWith(expect.objectContaining({
      accountId: DAILY_ID, counterpartAccountId: dollars.id, amountMinor: 1200, counterpartAmountMinor: 1540,
    })));
    expect(addTransaction).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });

  it('a date of today is a transaction, and offers no Repeats', async () => {
    openModal();
    fillDraft();
    expect(screen.queryByTestId('expected-date-note')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Repeats')).not.toBeInTheDocument();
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
