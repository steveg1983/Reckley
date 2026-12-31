import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { dataPort } from '@data';
import ExpectedItemControls from './ExpectedItemControls';
import { sayTargetOf } from '../../utils/expectedSay';
import { __resetAppContextValue, __setAppContextValue } from '../../test/mocks/AppContextSupabase';
import { addDays, type ExpectedItem } from '../../utils/expectedItems';
import { todayIsoDay } from '../../utils/futureDate';

vi.mock('../../contexts/ToastContext', () => ({
  useToast: () => ({ showError: vi.fn(), showSuccess: vi.fn() }),
}));

const addTransaction = vi.fn();

/**
 * The owner's say about one occurrence, as the controls write it (owner, 2 Dec
 * 2026). Every payee and figure invented: the repo is public.
 */

const pattern = (overrides: Partial<ExpectedItem> = {}): ExpectedItem => ({
  key: 'acc-1::out::energy co',
  source: 'pattern',
  accountId: 'acc-1',
  date: '2026-12-15',
  label: 'ENERGY CO',
  amount: -60,
  direction: 'out',
  patternKey: 'acc-1::out::energy co',
  itemId: null,
  kind: 'payment',
  counterpartAccountId: null,
  cadence: 'monthly',
  cadenceLabel: 'monthly',
  about: false,
  state: 'upcoming',
  say: null,
  changedFrom: null,
  ...overrides,
});

const setExpectedSay = vi.fn();
const clearExpectedSay = vi.fn();
const deleteExpectedItem = vi.fn();

beforeEach(() => {
  addTransaction.mockReset().mockImplementation(async (row: object) => ({ ...row, id: 'tx-new' }));
  setExpectedSay.mockReset().mockResolvedValue({});
  clearExpectedSay.mockReset().mockResolvedValue(undefined);
  deleteExpectedItem.mockReset().mockResolvedValue(undefined);
  __setAppContextValue({
    expectedPlans: {
      items: [{
        id: 'item-1', accountId: 'acc-1', counterpartAccountId: null, description: 'Window cleaner',
        amountMinor: 2000, direction: 'out', categoryId: null, firstDate: '2026-12-10', repeats: 'monthly', endsOn: null,
      }],
      says: [],
    },
    setExpectedSay,
    clearExpectedSay,
    deleteExpectedItem,
    addTransaction,
  });
});

afterEach(() => {
  cleanup();
  __resetAppContextValue();
});

const open = (item: ExpectedItem): void => {
  render(<ExpectedItemControls item={item} />);
  fireEvent.click(screen.getByRole('button', { name: /Options/ }));
};

describe('the say about one occurrence', () => {
  it('names a pattern by its key without the account, and a hand-made item by its id', () => {
    expect(sayTargetOf(pattern())).toEqual({
      accountId: 'acc-1', patternSubject: 'out::energy co', expectedItemId: null, occurrenceDate: '2026-12-15',
    });
    expect(sayTargetOf(pattern({ source: 'hand', patternKey: null, itemId: 'item-1', key: 'item:item-1' }))).toEqual({
      accountId: 'acc-1', patternSubject: null, expectedItemId: 'item-1', occurrenceDate: '2026-12-15',
    });
  });

  it('skips this one', async () => {
    open(pattern());
    fireEvent.click(screen.getByRole('button', { name: 'Skip this one' }));
    await waitFor(() => expect(setExpectedSay).toHaveBeenCalledWith(
      { accountId: 'acc-1', patternSubject: 'out::energy co', expectedItemId: null, occurrenceDate: '2026-12-15' },
      'skip',
      null
    ));
  });

  it('changes this one’s amount, exactly, in pennies', async () => {
    open(pattern());
    fireEvent.click(screen.getByRole('button', { name: "Change this one's amount" }));
    fireEvent.change(screen.getByLabelText("This one's amount"), { target: { value: '75.50' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(setExpectedSay).toHaveBeenCalledWith(expect.anything(), 'amount', 7550));
  });

  it('puts back a dropped one, or skips it', async () => {
    open(pattern({ state: 'dropped' }));
    expect(screen.getByRole('button', { name: 'Skip this one' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Put back' }));
    await waitFor(() => expect(setExpectedSay).toHaveBeenCalledWith(expect.anything(), 'keep', null));
  });

  it('undoes a say by withdrawing it', async () => {
    open(pattern({ say: { id: 'say-9', say: 'skip' } }));
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    await waitFor(() => expect(clearExpectedSay).toHaveBeenCalledWith('say-9'));
    expect(setExpectedSay).not.toHaveBeenCalled();
  });

  it('offers a hand-made item’s edit and delete, and deletes it only once asked twice', async () => {
    open(pattern({ source: 'hand', patternKey: null, itemId: 'item-1', key: 'item:item-1', label: 'Window cleaner' }));
    expect(screen.getByRole('button', { name: 'Edit item' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Delete item' }));
    expect(deleteExpectedItem).not.toHaveBeenCalled();
    expect(screen.getByText(/Delete Window cleaner and every date it repeats on\?/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(deleteExpectedItem).toHaveBeenCalledWith('item-1'));
  });

  it('a pattern offers no edit or delete: only a hand-made item has one', () => {
    open(pattern());
    expect(screen.queryByRole('button', { name: 'Edit item' })).not.toBeInTheDocument();
  });
});

describe('enter it now', () => {
  it('is not offered on an occurrence after today', () => {
    open(pattern({ state: 'upcoming', date: addDays(todayIsoDay(), 3) }));
    expect(screen.queryByRole('button', { name: 'Enter it now' })).not.toBeInTheDocument();
  });

  it('is not offered on one dropped and not put back', () => {
    open(pattern({ state: 'dropped', date: addDays(todayIsoDay(), -20) }));
    expect(screen.queryByRole('button', { name: 'Enter it now' })).not.toBeInTheDocument();
  });

  it('enters a late one as one unticked row that remembers the occurrence', async () => {
    const date = addDays(todayIsoDay(), -2);
    open(pattern({ state: 'late', date, categoryId: 'cat-bills' }));
    fireEvent.click(screen.getByRole('button', { name: 'Enter it now' }));
    fireEvent.change(screen.getByLabelText('Amount'), { target: { value: '61.25' } });
    fireEvent.click(screen.getByRole('button', { name: 'Enter' }));
    await waitFor(() => expect(addTransaction).toHaveBeenCalledTimes(1));
    expect(addTransaction.mock.calls[0][0]).toMatchObject({
      accountId: 'acc-1',
      amount: -61.25,
      type: 'expense',
      category: 'cat-bills',
      cleared: false,
      origin: 'expected',
      originPatternSubject: 'out::energy co',
      originExpectedItemId: null,
      originOccurrenceDate: date,
    });
  });
});

describe('a transfer between accounts in different currencies', () => {
  const transfer = (): ExpectedItem => pattern({
    key: 'item:item-1', source: 'hand', patternKey: null, itemId: 'item-1', kind: 'transfer', label: 'Holiday money',
    amount: -100, counterpartAccountId: 'acc-2', counterpartAmount: 125, date: todayIsoDay(), state: 'due',
  });
  const linkTransferPair = vi.fn();

  beforeEach(() => {
    linkTransferPair.mockReset().mockResolvedValue(undefined);
    __setAppContextValue({
      accounts: [
        { id: 'acc-1', name: 'Current', type: 'current', balance: 0, currency: 'GBP', lastUpdated: new Date() },
        { id: 'acc-2', name: 'Dollars', type: 'savings', balance: 0, currency: 'USD', lastUpdated: new Date() },
      ],
      categories: [],
      expectedPlans: { items: [], says: [] },
      setExpectedSay, clearExpectedSay, deleteExpectedItem, addTransaction, linkTransferPair,
    });
  });

  it('changes both sides at once', async () => {
    open(transfer());
    fireEvent.click(screen.getByRole('button', { name: /Change this one/ }));
    fireEvent.change(screen.getByLabelText('Current (GBP)'), { target: { value: '200' } });
    fireEvent.change(screen.getByLabelText('Dollars (USD)'), { target: { value: '251.30' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(setExpectedSay).toHaveBeenCalledWith(expect.anything(), 'amount', 20000, 25130));
  });

  it('enters both sides as given, then links them', async () => {
    open(transfer());
    fireEvent.click(screen.getByRole('button', { name: 'Enter it now' }));
    fireEvent.change(screen.getByLabelText('Dollars (USD)'), { target: { value: '124.10' } });
    fireEvent.click(screen.getByRole('button', { name: 'Enter' }));
    await waitFor(() => expect(linkTransferPair).toHaveBeenCalledTimes(1));
    expect(addTransaction.mock.calls.map(([row]) => [row.accountId, row.amount])).toEqual([['acc-1', -100], ['acc-2', 124.1]]);
  });
});

it('names the other account, and its currency, when that account has been closed', async () => {
  const held = { type: 'current' as const, balance: 0, lastUpdated: new Date('2026-01-01') };
  vi.spyOn(dataPort, 'listClosedAccounts').mockResolvedValue([
    { ...held, id: 'acc-shut', name: 'Old Dollars', currency: 'USD', isActive: false },
  ]);
  __setAppContextValue({ accounts: [{ ...held, id: 'acc-1', name: 'Everyday', currency: 'GBP', isActive: true }] });
  open(pattern({ source: 'hand', patternKey: null, itemId: 'item-1', kind: 'transfer', counterpartAccountId: 'acc-shut', counterpartAmount: 75 }));
  fireEvent.click(screen.getByRole('button', { name: "Change this one's amount" }));
  expect(await screen.findByText(/Old Dollars \(USD\)/)).toBeInTheDocument();
});
