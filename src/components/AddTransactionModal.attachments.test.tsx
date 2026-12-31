import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import AddTransactionModal from './AddTransactionModal';
import AskUserHost from './common/AskUserHost';
import { PreferencesProvider } from '../contexts/PreferencesContext';
import { ToastProvider } from '../contexts/ToastContext';
import { __setAppContextValue, __resetAppContextValue } from '../test/mocks/AppContextSupabase';
import type { Account, Category } from '../types';

/**
 * A file chosen while a transaction is being added belongs to nothing until it
 * is saved, so it is attached afterwards, to the row that was made. By then the
 * money is in the ledger: a file that fails must never look like a transaction
 * that failed, or it would be entered twice.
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

const store = vi.hoisted(() => ({
  canKeepAttachments: () => true,
  attachToCloudTransaction: vi.fn(),
  cloudAttachmentStore: {}
}));
vi.mock('../services/attachments/attachmentStore', () => store);
vi.mock('./MarkdownEditor', () => ({ default: () => <div data-testid="markdown-editor" /> }));
vi.mock('./CategoryCreationModal', () => ({ default: () => null }));

const addTransaction = vi.fn();
const onClose = vi.fn();
const receipt = new File(['%PDF'], 'receipt.pdf', { type: 'application/pdf' });

beforeEach(() => {
  onClose.mockReset();
  store.attachToCloudTransaction.mockReset().mockResolvedValue([]);
  addTransaction.mockReset().mockResolvedValue({ id: 'saved-1' });
  __setAppContextValue({
    addTransaction,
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

const fillAndSave = async (): Promise<void> => {
  render(
    <PreferencesProvider>
      <ToastProvider>
        <AddTransactionModal isOpen onClose={onClose} initialAccountId={DAILY.id} />
        <AskUserHost />
      </ToastProvider>
    </PreferencesProvider>
  );
  fireEvent.change(screen.getByLabelText('Transaction description'), { target: { value: 'Synthetic greengrocer' } });
  fireEvent.change(screen.getByLabelText('Transaction amount'), { target: { value: '12' } });
  fireEvent.click(screen.getByRole('combobox', { name: 'Select transaction category' }));
  fireEvent.click(screen.getByRole('option', { name: 'Greengrocer' }));
  await userEvent.upload(await screen.findByLabelText('Choose files to attach'), receipt);
  expect(screen.getByText('receipt.pdf')).toBeInTheDocument();
  expect(store.attachToCloudTransaction).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: /Add Transaction/i }));
};

describe('attaching a file while adding a transaction', () => {
  it('attaches it to the row that was saved', async () => {
    await fillAndSave();
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(store.attachToCloudTransaction).toHaveBeenCalledWith('saved-1', [receipt]);
  });

  it('says what was not attached, and does not ask for the transaction again', async () => {
    store.attachToCloudTransaction.mockResolvedValue(['receipt.pdf: The file did not arrive.']);
    await fillAndSave();
    expect(await screen.findByText(/The transaction was saved\. receipt\.pdf: The file did not arrive\./)).toBeInTheDocument();
    expect(onClose).toHaveBeenCalled();
    expect(addTransaction).toHaveBeenCalledTimes(1);
  });
});
