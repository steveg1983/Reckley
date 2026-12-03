/**
 * EditTransactionModal: no transaction dated after today (owner, 1 to 2 Dec
 * 2026), without trapping a row that already is.
 *
 * A row dated after today from before the rule existed must still take a new
 * category, amount or note: refusing every save of it would leave its owner
 * unable to correct anything but the date. Only SETTING or MOVING a date to a
 * day after today is refused, and the editor says which case it is in.
 *
 * "Today" is the real clock here, so the future dates are in 2099.
 *
 * Every name and figure below is invented: this repo is public.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import EditTransactionModal from './EditTransactionModal';
import { FUTURE_DATE_MESSAGE, FUTURE_DATED_ROW_NOTE } from '../utils/futureDate';
import type { Account, Transaction } from '../types';

const mocks = vi.hoisted(() => ({
  app: {
    accounts: [] as Account[],
    transactions: [] as Transaction[],
    categories: [
      { id: 'type-expense', name: 'Expenses', type: 'expense', level: 'type' },
      { id: 'sub-food', name: 'Food', type: 'expense', level: 'sub', parentId: 'type-expense' },
      { id: 'det-groceries', name: 'Groceries', type: 'expense', level: 'detail', parentId: 'sub-food' },
      { id: 'det-dining', name: 'Dining out', type: 'expense', level: 'detail', parentId: 'sub-food' },
    ],
    getSubCategories: (parentId?: string) =>
      [{ id: 'sub-food', name: 'Food', type: 'expense', level: 'sub', parentId: 'type-expense' }]
        .filter(c => c.parentId === parentId),
    getDetailCategories: (parentId?: string) =>
      [
        { id: 'det-groceries', name: 'Groceries', type: 'expense', level: 'detail', parentId: 'sub-food' },
        { id: 'det-dining', name: 'Dining out', type: 'expense', level: 'detail', parentId: 'sub-food' },
      ].filter(c => c.parentId === parentId),
    updateTransaction: vi.fn(async () => {}),
    deleteTransaction: vi.fn(),
    getTransactionSplits: vi.fn(async () => []),
    setTransactionSplits: vi.fn(async () => ({ isSplit: false, splitCount: 0, amount: 0 })),
    linkTransferPair: vi.fn(async () => ({ a: {}, b: {} })),
    createTransferCounterpart: vi.fn(async () => ({ source: {}, counterpart: {} })),
    suggestionDismissals: [],
    suggestionDismissalsStatus: 'ready',
    dismissSuggestion: vi.fn(async () => {}),
    restoreSuggestion: vi.fn(async () => {}),
  },
}));

vi.mock('react-router-dom', async () => {
  const actual = await vi.importActual<typeof import('react-router-dom')>('react-router-dom');
  return {
    ...actual,
    useNavigate: () => vi.fn(),
    useLocation: () => ({ pathname: '/find', search: '', hash: '', state: null, key: 'test' }),
  };
});

vi.mock('../contexts/AppContextSupabase', () => ({ useApp: () => mocks.app }));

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

vi.mock('../hooks/useTransactionNotifications', () => ({
  useTransactionNotifications: () => ({ addTransaction: vi.fn(async () => {}) }),
}));

vi.mock('../hooks/usePayeeMemory', () => ({
  usePayeeMemory: () => ({ propagateCategory: vi.fn(async () => {}) }),
}));

vi.mock('./common/Modal', () => ({
  Modal: ({ isOpen, children, title }: { isOpen: boolean; children: ReactNode; title: string }) =>
    isOpen ? <div role="dialog" aria-label={title}>{children}</div> : null,
  ModalBody: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  ModalFooter: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}));

vi.mock('./TagSelector', () => ({ default: () => <div data-testid="tag-selector" /> }));
vi.mock('./MarkdownEditor', () => ({ default: () => <div data-testid="markdown-editor" /> }));
vi.mock('./attachments/TransactionAttachments', () => ({ default: () => <div data-testid="transaction-attachments" /> }));
vi.mock('./CategoryCreationModal', () => ({ default: () => null }));

/** UUID-shaped, because the save runs the real ValidationService. */
const ACCOUNT_ID = '11111111-1111-4111-8111-111111111111';
const TRANSACTION_ID = '22222222-2222-4222-8222-222222222222';

const ACCOUNT: Account = {
  id: ACCOUNT_ID,
  name: 'Synthetic Current',
  type: 'current',
  balance: 500,
  currency: 'GBP',
  lastUpdated: new Date('2026-04-01'),
  isActive: true,
};

const row = (over: Partial<Transaction> = {}): Transaction => ({
  id: TRANSACTION_ID,
  date: new Date('2026-04-02'),
  description: 'Synthetic editor row',
  amount: -18.25,
  type: 'expense',
  category: 'det-groceries',
  categoryConfirmed: true,
  accountId: ACCOUNT_ID,
  cleared: false,
  ...over,
});

const dateField = (): HTMLElement => screen.getByRole('textbox', { name: 'Transaction date' });

const savedUpdates = (): Record<string, unknown> => {
  const call = mocks.app.updateTransaction.mock.calls[0];
  if (!call) throw new Error('nothing was saved');
  return call[1] as unknown as Record<string, unknown>;
};

describe('EditTransactionModal: no transaction after today', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.app.accounts = [ACCOUNT];
    mocks.app.transactions = [];
  });

  it('refuses a date moved to after today, saying why at the field and writing nothing', async () => {
    render(<EditTransactionModal isOpen onClose={vi.fn()} transaction={row()} />);

    fireEvent.change(dateField(), { target: { value: '01/03/2099' } });

    // Said before Save, at the field.
    expect(screen.getByRole('alert')).toHaveTextContent(FUTURE_DATE_MESSAGE);
    expect(dateField()).toHaveAttribute('aria-invalid', 'true');

    fireEvent.click(screen.getByRole('button', { name: 'Save Changes' }));

    await waitFor(() => expect(screen.getAllByText(FUTURE_DATE_MESSAGE).length).toBeGreaterThan(1));
    expect(mocks.app.updateTransaction).not.toHaveBeenCalled();
  });

  it('says so when the row open in it is already dated after today', () => {
    render(<EditTransactionModal isOpen onClose={vi.fn()} transaction={row({ date: new Date('2099-03-01') })} />);

    expect(screen.getByText(FUTURE_DATED_ROW_NOTE)).toBeInTheDocument();
    expect(screen.queryByText(FUTURE_DATE_MESSAGE)).not.toBeInTheDocument();
  });

  it('still saves a new category on such a row, keeping its date', async () => {
    render(<EditTransactionModal isOpen onClose={vi.fn()} transaction={row({ date: new Date('2099-03-01') })} />);

    fireEvent.click(screen.getByRole('combobox', { name: 'Category' }));
    fireEvent.click(screen.getByText('Dining out'));
    fireEvent.click(screen.getByRole('button', { name: 'Save Changes' }));

    await waitFor(() => expect(mocks.app.updateTransaction).toHaveBeenCalledTimes(1));
    expect(savedUpdates()).toMatchObject({ category: 'det-dining' });
    const saved = savedUpdates().date;
    expect(saved instanceof Date ? saved.toISOString().slice(0, 10) : saved).toBe('2099-03-01');
  });

  it('refuses moving such a row to a different day that is still after today', async () => {
    render(<EditTransactionModal isOpen onClose={vi.fn()} transaction={row({ date: new Date('2099-03-01') })} />);

    fireEvent.change(dateField(), { target: { value: '02/03/2099' } });
    expect(screen.getByRole('alert')).toHaveTextContent(FUTURE_DATE_MESSAGE);

    fireEvent.click(screen.getByRole('button', { name: 'Save Changes' }));
    await waitFor(() => expect(screen.getAllByText(FUTURE_DATE_MESSAGE).length).toBeGreaterThan(1));
    expect(mocks.app.updateTransaction).not.toHaveBeenCalled();
  });
});
