import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import type { Account, Transaction } from '../types';
import OneSidedTransfers from './OneSidedTransfers';

const app = vi.hoisted(() => ({
  accounts: [] as unknown[],
  transactions: [] as unknown[],
  categories: [] as unknown[],
  addTransaction: vi.fn(),
  updateTransaction: vi.fn(),
  deleteTransaction: vi.fn(),
  linkTransferPair: vi.fn(),
  createTransferCounterpart: vi.fn(),
}));
const toast = vi.hoisted(() => ({ showSuccess: vi.fn(), showError: vi.fn() }));

vi.mock('../contexts/AppContextSupabase', () => ({ useApp: () => app }));
vi.mock('../contexts/ToastContext', () => ({ useToast: () => toast }));
vi.mock('../hooks/useCurrencyDecimal', () => ({
  useCurrencyDecimal: () => ({ formatCurrency: (n: number, c = 'GBP') => `${c} ${Number(n).toFixed(2)}` }),
}));

const account = (id: string, name: string, over: Partial<Account> = {}): Account => ({
  id, name, type: 'savings', balance: 200, currency: 'GBP', lastUpdated: new Date('2026-03-01'), ...over,
});
const current = account('current', 'Current');
const savings = account('savings', 'Savings');
const old = account('old', 'Old Savings', { isActive: false });
const euros = account('euros', 'Euros', { currency: 'EUR' });

const leg: Transaction = {
  id: 'leg', date: new Date('2026-03-01'), description: 'Moved out', amount: -50, type: 'transfer',
  accountId: 'current', category: '', cleared: false,
};
const match: Transaction = {
  ...leg, id: 'match', amount: 50, accountId: 'savings', description: 'Moved in', type: 'income',
};

const draw = (namedAccountId?: string, row: Transaction = leg): void => {
  render(
    <MemoryRouter>
      <OneSidedTransfers
        transfers={[namedAccountId ? { row, namedAccountId } : { row }]}
        accounts={[current, savings, old, euros]}
      />
    </MemoryRouter>
  );
};
const find = (): void => { fireEvent.click(screen.getByRole('button', { name: 'Find the other side of Moved out' })); };

beforeEach(() => {
  vi.clearAllMocks();
  app.accounts = [current, savings, euros];
  app.transactions = [leg];
  app.linkTransferPair.mockResolvedValue({});
  app.createTransferCounterpart.mockResolvedValue({});
  app.updateTransaction.mockResolvedValue(undefined);
});

describe('OneSidedTransfers', () => {
  it('links the row that is already in the other account', async () => {
    app.transactions = [leg, match];
    draw('savings');
    find();
    fireEvent.click(screen.getByRole('button', { name: 'Link as transfer' }));
    await waitFor(() => expect(app.linkTransferPair).toHaveBeenCalledWith('leg', 'match'));
    expect(app.createTransferCounterpart).not.toHaveBeenCalled();
    expect(toast.showSuccess).toHaveBeenCalled();
  });

  it('says both balances before it adds the missing side', async () => {
    draw('savings');
    find();
    expect(screen.getByText(/takes Savings from GBP 200\.00 to GBP 250\.00/)).toBeInTheDocument();
    expect(app.createTransferCounterpart).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Create the other side' }));
    await waitFor(() => expect(app.createTransferCounterpart).toHaveBeenCalledWith('leg', 'savings'));
  });

  it('asks which account when the row does not say, and never offers its own', async () => {
    draw();
    expect(screen.getByRole('button', { name: 'Find the other side of Moved out' })).toBeDisabled();
    expect(screen.queryByRole('option', { name: 'Current' })).toBeNull();
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'savings' } });
    find();
    fireEvent.click(screen.getByRole('button', { name: 'Create the other side' }));
    await waitFor(() => expect(app.createTransferCounterpart).toHaveBeenCalledWith('leg', 'savings'));
  });

  it('adds nothing to a closed account, and says why', () => {
    draw('old');
    find();
    expect(screen.getByRole('status')).toHaveTextContent('Nothing in Old Savings matches this, and that account is closed.');
    expect(screen.queryByRole('button', { name: 'Create the other side' })).toBeNull();
  });

  it('links into a closed account, still without offering to add there', () => {
    app.transactions = [leg, { ...match, accountId: 'old' }];
    draw('old');
    find();
    expect(screen.getByRole('button', { name: 'Link as transfer' })).toBeEnabled();
    expect(screen.queryByRole('button', { name: 'Create new instead' })).toBeNull();
  });

  it('asks what arrived when the other account is in another currency', () => {
    draw('euros');
    find();
    expect(screen.getByText(/Euros is at EUR 200\.00 now/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Create the other side' }));
    expect(app.createTransferCounterpart).not.toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: 'Create the other side' })).toBeNull();
  });

  it('keeps the question up when the write is refused', async () => {
    app.createTransferCounterpart.mockRejectedValue(new Error('refused'));
    draw('savings');
    find();
    fireEvent.click(screen.getByRole('button', { name: 'Create the other side' }));
    await waitFor(() => expect(toast.showError).toHaveBeenCalled());
    expect(screen.getByRole('button', { name: 'Create the other side' })).toBeInTheDocument();
  });

  it('ends the review of a row that was waiting for one', async () => {
    app.transactions = [leg, match];
    draw('savings', { ...leg, needsReview: true });
    find();
    fireEvent.click(screen.getByRole('button', { name: 'Link as transfer' }));
    await waitFor(() => expect(app.updateTransaction).toHaveBeenCalledWith('leg', { needsReview: false }));
  });
});
