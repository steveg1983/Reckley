/**
 * A tag on the ticked rows (owner, 1 Dec 2026: "add TAGS to the existing
 * filter-and-move tool"), through the housekeeping mount.
 *
 * What these pin: the press writes `tags` and nothing else (it is not a
 * filing), only to rows it changes, only after a yes, and the one shot back
 * restores each row's own tags. Every name and amount is invented.
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup, waitFor } from '@testing-library/react';
import RecategoriseSection from './RecategoriseSection';
import { __setAppContextValue, __resetAppContextValue } from '../test/mocks/AppContextSupabase';
import type { Category, Transaction } from '../types';

const toast = vi.hoisted(() => ({
  showSuccess: vi.fn(), showError: vi.fn(), showWarning: vi.fn(),
  showInfo: vi.fn(), showToast: vi.fn(), dismissToast: vi.fn(),
}));
vi.mock('../contexts/ToastContext', () => ({ useToast: () => toast }));

vi.mock('../hooks/useCurrencyDecimal', () => ({
  useCurrencyDecimal: () => ({
    formatCurrency: (amount: number) => `£${Number(amount).toFixed(2)}`,
    displayCurrency: 'GBP', getCurrencySymbol: () => '£',
    convert: vi.fn(), convertAndFormat: vi.fn(), convertAndSum: vi.fn(),
  }),
}));

vi.mock('../hooks/useAccountNames', () => ({
  useAccountCurrencies: () => () => undefined,
  useAccountNames: () => (id: string) => id,
}));

const CATEGORIES: Category[] = [
  { id: 'type-expense', name: 'Expenses', type: 'expense', level: 'type', isSystem: true },
  { id: 'sub-day', name: 'Day to day', type: 'expense', level: 'sub', parentId: 'type-expense' },
  { id: 'cat-travel', name: 'Travel', type: 'expense', level: 'detail', parentId: 'sub-day' },
];

const walkChildren = (parentId?: string): Category[] =>
  CATEGORIES.filter(category => category.parentId === parentId);

const txn = (over: Partial<Transaction> & { id: string }): Transaction => ({
  date: new Date(2026, 6, 14),
  amount: -30,
  description: 'Harbour Ferry',
  category: 'cat-travel',
  accountId: 'acc-current',
  type: 'expense',
  categoryConfirmed: true,
  needsReview: false,
  ...over,
});

const PLAIN = txn({ id: 'txn-plain' });
const TAGGED = txn({ id: 'txn-tagged', description: 'Harbour Ferry return', tags: ['holiday'] });
const OTHER = txn({ id: 'txn-other', description: 'Harbour Ferry snack', tags: ['food'] });

const setup = (transactions: Transaction[]) => {
  const updateTransaction = vi.fn(async (..._args: unknown[]) => {});
  const deleteTransaction = vi.fn(async (..._args: unknown[]) => {});
  __setAppContextValue({
    transactions,
    categories: CATEGORIES,
    getSubCategories: walkChildren,
    getDetailCategories: walkChildren,
    updateTransaction,
    deleteTransaction,
  });
  render(<RecategoriseSection />);
  fireEvent.click(screen.getByRole('button', { name: 'Show' }));
  fireEvent.change(screen.getByLabelText('Words to look for, filter 1'), { target: { value: 'Harbour Ferry' } });
  fireEvent.click(screen.getByLabelText(/^Select all/));
  return { updateTransaction, deleteTransaction };
};

const tagField = (): HTMLElement => screen.getByLabelText('Tag to add to or take off the selected transactions');
const typeTag = (value: string): void => {
  fireEvent.change(tagField(), { target: { value } });
};
const addButton = (): HTMLElement => screen.getByRole('button', { name: 'Add tag' });
const removeButton = (): HTMLElement => screen.getByRole('button', { name: 'Take tag off' });

beforeEach(() => vi.clearAllMocks());
afterEach(() => { cleanup(); __resetAppContextValue(); });

describe('a tag on the ticked rows', () => {
  it('offers nothing to press until a tag is typed, and then only a press that would change a row', () => {
    setup([PLAIN, TAGGED]);
    expect(addButton()).toBeDisabled();
    expect(removeButton()).toBeDisabled();

    typeTag('holiday');
    expect(addButton()).toBeEnabled();
    expect(removeButton()).toBeEnabled();

    // Nobody carries it, so there is nothing to take off.
    typeTag('work');
    expect(addButton()).toBeEnabled();
    expect(removeButton()).toBeDisabled();
  });

  it('cannot add a tag every ticked row already carries', () => {
    setup([TAGGED]);
    typeTag('holiday');
    expect(addButton()).toBeDisabled();
    expect(removeButton()).toBeEnabled();
  });

  it('asks first, and a Cancel writes nothing', () => {
    const { updateTransaction } = setup([PLAIN, TAGGED]);
    typeTag('holiday');
    fireEvent.click(addButton());

    expect(screen.getByText('Add the tag to 1 transaction?')).toBeInTheDocument();
    expect(screen.getByText(/1 already carry it and will be left alone\./)).toBeInTheDocument();
    expect(updateTransaction).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(updateTransaction).not.toHaveBeenCalled();
  });

  it('adds the tag to the rows without it, writing tags and nothing else', async () => {
    const { updateTransaction, deleteTransaction } = setup([PLAIN, TAGGED, OTHER]);
    typeTag('  holiday ');
    fireEvent.click(addButton());
    fireEvent.click(screen.getByRole('button', { name: 'Add it' }));

    await waitFor(() => expect(updateTransaction).toHaveBeenCalledTimes(2));
    expect(updateTransaction).toHaveBeenCalledWith('txn-plain', { tags: ['holiday'] });
    expect(updateTransaction).toHaveBeenCalledWith('txn-other', { tags: ['food', 'holiday'] });
    // The row that carried it already is not rewritten to say what it said.
    expect(updateTransaction).not.toHaveBeenCalledWith('txn-tagged', expect.anything());
    expect(deleteTransaction).not.toHaveBeenCalled();

    const account = await screen.findByText(/now carry the tag “holiday”\./);
    expect(account).toHaveTextContent('2 transactions now carry the tag “holiday”.');
    expect(account).toHaveTextContent('1 already had it and was left alone.');
  });

  it('takes a tag off only the rows that carry it, and keeps their other tags', async () => {
    const both = txn({ id: 'txn-both', description: 'Harbour Ferry car', tags: ['holiday', 'car'] });
    const { updateTransaction } = setup([PLAIN, TAGGED, both]);
    typeTag('holiday');
    fireEvent.click(removeButton());
    expect(screen.getByText('Take the tag off 2 transactions?')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Take it off' }));

    await waitFor(() => expect(updateTransaction).toHaveBeenCalledTimes(2));
    expect(updateTransaction).toHaveBeenCalledWith('txn-tagged', { tags: [] });
    expect(updateTransaction).toHaveBeenCalledWith('txn-both', { tags: ['car'] });
    expect(await screen.findByText(/no longer carry the tag “holiday”\./)).toBeInTheDocument();
  });

  it('reads a tag as it is written: another capital is another tag', () => {
    setup([TAGGED]);
    typeTag('Holiday');
    expect(addButton()).toBeEnabled();
    expect(removeButton()).toBeDisabled();
  });

  it('the one shot back gives each row its own tags again', async () => {
    const { updateTransaction } = setup([PLAIN, OTHER]);
    typeTag('holiday');
    fireEvent.click(addButton());
    fireEvent.click(screen.getByRole('button', { name: 'Add it' }));
    await waitFor(() => expect(updateTransaction).toHaveBeenCalledTimes(2));

    updateTransaction.mockClear();
    fireEvent.click(await screen.findByRole('button', { name: 'Undo' }));
    await waitFor(() => expect(updateTransaction).toHaveBeenCalledTimes(2));
    expect(updateTransaction).toHaveBeenCalledWith('txn-plain', { tags: [] });
    expect(updateTransaction).toHaveBeenCalledWith('txn-other', { tags: ['food'] });

    expect(await screen.findByText(/tags\s+back as they were\./)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Undo' })).not.toBeInTheDocument();
  });

  it('says how many could not be changed, and leaves them out of the undo', async () => {
    const { updateTransaction } = setup([PLAIN, OTHER]);
    updateTransaction.mockImplementationOnce(async () => { throw new Error('refused'); });
    typeTag('holiday');
    fireEvent.click(addButton());
    fireEvent.click(screen.getByRole('button', { name: 'Add it' }));

    expect(await screen.findByText(/1 could not be changed and is as it was\./)).toBeInTheDocument();
    updateTransaction.mockClear();
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    await waitFor(() => expect(updateTransaction).toHaveBeenCalledTimes(1));
  });
});
