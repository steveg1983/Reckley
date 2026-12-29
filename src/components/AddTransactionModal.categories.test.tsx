/**
 * The add form offers the account's own categories.
 *
 * It looked for the tree under 'type-expense', an id only the signed-out app
 * has. On a real account the ids are the database's, so the list was empty and
 * nothing could be saved. Every name below is invented.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import AddTransactionModal from './AddTransactionModal';
import { PreferencesProvider } from '../contexts/PreferencesContext';
import { __resetAppContextValue, __setAppContextValue } from '../test/mocks/AppContextSupabase';
import type { Account, Category } from '../types';

const id = (n: number): string => `2f4b1c1e-0000-4000-8000-00000000000${n}`;

const ACCOUNT: Account = {
  id: id(9), name: 'Synthetic Daily', type: 'current', balance: 400,
  currency: 'GBP', lastUpdated: new Date('2026-01-01'), isActive: true
};
const CATEGORIES: Category[] = [
  { id: id(1), name: 'Expense', type: 'expense', level: 'type' },
  { id: id(2), name: 'Food', type: 'expense', level: 'sub', parentId: id(1) },
  { id: id(3), name: 'Greengrocer', type: 'expense', level: 'detail', parentId: id(2) },
  { id: id(4), name: 'Revaluation', type: 'both', level: 'type', isRevaluationCategory: true },
  { id: id(5), name: 'Account Adjustment', type: 'both', level: 'detail', parentId: id(4), isRevaluationCategory: true },
  { id: id(6), name: 'Income', type: 'income', level: 'type' },
  { id: id(7), name: 'Pay', type: 'income', level: 'sub', parentId: id(6) },
  { id: id(8), name: 'Wages', type: 'income', level: 'detail', parentId: id(7) }
];

const addTransaction = vi.fn();

vi.mock('../contexts/ToastContext', () => ({
  useToast: () => ({ showToast: vi.fn(), showSuccess: vi.fn(), showError: vi.fn(), showWarning: vi.fn(), showInfo: vi.fn(), dismissToast: vi.fn() })
}));
vi.mock('./MarkdownEditor', () => ({ default: () => <div /> }));
vi.mock('./CategoryCreationModal', () => ({
  default: ({ isOpen, onCategoryCreated }: { isOpen: boolean; onCategoryCreated: (id: string) => void }) =>
    isOpen ? <button type="button" onClick={() => onCategoryCreated('new-one')}>Make it</button> : null
}));

const provide = (categories: Category[]): void => {
  const under = (parentId?: string): Category[] => categories.filter(c => c.parentId === parentId);
  __setAppContextValue({ addTransaction, accounts: [ACCOUNT], categories, getSubCategories: under, getDetailCategories: under });
};
const form = (): React.JSX.Element => (
  <PreferencesProvider><AddTransactionModal isOpen onClose={vi.fn()} initialAccountId={ACCOUNT.id} /></PreferencesProvider>
);
const picker = (): HTMLElement => screen.getByRole('combobox', { name: 'Select transaction category' });
const fill = (): void => {
  fireEvent.change(screen.getByLabelText('Transaction description'), { target: { value: 'Synthetic provision' } });
  fireEvent.change(screen.getByLabelText('Transaction amount'), { target: { value: '12' } });
};
const save = (): void => { fireEvent.click(screen.getByRole('button', { name: 'Add Transaction' })); };

beforeEach(() => {
  addTransaction.mockReset().mockResolvedValue({ id: 'made' });
  provide(CATEGORIES);
});
afterEach(() => {
  cleanup();
  __resetAppContextValue();
});

describe('the add form’s categories', () => {
  it('lists a real account’s categories, and a change in value beside them', async () => {
    render(form());
    fill();
    fireEvent.click(picker());
    expect(screen.getByRole('option', { name: 'Greengrocer' })).toBeInTheDocument();
    expect(screen.queryByRole('option', { name: 'Wages' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('option', { name: 'Account Adjustment' }));
    save();
    await waitFor(() => expect(addTransaction).toHaveBeenCalledTimes(1));
    expect(addTransaction.mock.calls[0][0]).toMatchObject({ category: id(5), amount: -12 });
  });

  it('asks for one, and forgets it when the direction changes', async () => {
    render(form());
    fill();
    save();
    expect(await screen.findByText('Choose a category.')).toBeInTheDocument();
    fireEvent.click(picker());
    fireEvent.click(screen.getByRole('option', { name: 'Greengrocer' }));
    expect(screen.queryByText('Choose a category.')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Select income transaction type' }));
    expect(picker()).not.toHaveTextContent('Greengrocer');
    expect(addTransaction).not.toHaveBeenCalled();
  });

  it('chooses a category that was just made, once it is in the list', async () => {
    const view = render(form());
    fireEvent.click(screen.getByRole('button', { name: /Create new category/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Make it' }));
    provide([...CATEGORIES, { id: 'new-one', name: 'Fishmonger', type: 'expense', level: 'detail', parentId: id(2) }]);
    view.rerender(form());
    await waitFor(() => expect(picker()).toHaveTextContent('Fishmonger'));
  });
});
