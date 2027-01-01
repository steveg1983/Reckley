/** Find searches payments in accounts closed since, so it names those accounts. Every name and figure is invented. */
import React from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { dataPort } from '@data';
import { PreferencesProvider } from '../../contexts/PreferencesContext';
import { __resetAppContextValue, __setAppContextValue } from '../../test/mocks/AppContextSupabase';
import Find from '../Find';
import type { Account, Transaction } from '../../types';

const account = (id: string, name: string, over: Partial<Account> = {}): Account => ({
  id, name, type: 'current', balance: 0, currency: 'GBP', lastUpdated: new Date('2026-01-01'), isActive: true, ...over,
});
const row = (over: Partial<Transaction>): Transaction => ({
  id: 'x', date: new Date(Date.UTC(2026, 3, 1)), description: 'x', amount: -40, type: 'expense', category: '',
  accountId: 'open', cleared: false, ...over,
});

beforeEach(() => {
  vi.spyOn(dataPort, 'listClosedAccounts').mockResolvedValue([
    account('shut', 'Old Dollars', { currency: 'USD', isActive: false }),
  ]);
  __setAppContextValue({
    accounts: [account('open', 'Everyday')],
    categories: [],
    transactions: [
      row({ id: 't1', description: 'Halberd Diner', accountId: 'shut' }),
      row({ id: 't2', description: 'Halberd savings', type: 'transfer', category: 'transfer-out', transferAccountId: 'shut' }),
    ],
  });
});
afterEach(() => { vi.restoreAllMocks(); __resetAppContextValue(); });

it('names a closed account, prints its own currency, and says which one a transfer went to', async () => {
  render(<MemoryRouter initialEntries={['/find']}><PreferencesProvider><Find /></PreferencesProvider></MemoryRouter>);
  fireEvent.change(screen.getByLabelText('Find transactions by description, amount, category, tag or note'), { target: { value: 'Halberd' } });
  const paid = (await screen.findByText('Old Dollars (closed)')).closest('tr');
  if (!paid) throw new Error('no row');
  expect(within(paid).getByText(/\$40\.00/)).toBeInTheDocument();
  // Twice: its column, and the small line a phone draws in place of it.
  expect(screen.getAllByText(/Transfer > Old Dollars/)).toHaveLength(2);
  expect(paid.querySelector('.md\\:hidden')?.textContent).toContain('Old Dollars (closed)');
  expect(screen.queryByText(/Unknown/)).not.toBeInTheDocument();
});
