import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import Calendar from '../Calendar';
import type { Account } from '../../types';

/**
 * The running balance holds closed accounts' transactions, so it needs their
 * opening balances. Without them an account closed at nothing left minus its
 * opening balance on every day of the grid. Every figure is invented.
 */

vi.mock('../../contexts/AppContextSupabase', () => ({
  useApp: () => ({
    transactions: [
      { id: 'emptied', date: new Date(2020, 0, 5), amount: -400, type: 'expense', description: 'Moved out', accountId: 'closed', category: '' },
      { id: 'today', date: new Date(), amount: -50, type: 'expense', description: 'Lunch', accountId: 'open', category: '' },
    ],
    accounts: [{ id: 'open', name: 'Open', type: 'current', balance: 1000, openingBalance: 1000 }],
    transactionSplits: [],
    categories: [],
    suggestionDismissals: [],
  }),
}));

vi.mock('../../hooks/useHistoricalAccounts', () => ({
  useHistoricalAccounts: (open: Account[]) => [...open, { id: 'closed', name: 'Closed', type: 'savings', balance: 0, openingBalance: 400 }],
}));

vi.mock('../../hooks/useCurrencyDecimal', () => ({
  useCurrencyDecimal: () => ({ formatCurrency: (amount: number) => `£${Number(amount).toFixed(2)}` }),
}));

describe('Calendar, daily net worth with a closed account', () => {
  beforeEach(() => localStorage.clear());

  it('starts a closed account from its opening balance', () => {
    render(<MemoryRouter><Calendar /></MemoryRouter>);
    fireEvent.click(screen.getByLabelText('Daily net worth'));
    expect(screen.getAllByText('£950.00').length).toBeGreaterThan(0);
    expect(screen.queryByText('£550.00')).not.toBeInTheDocument();
  });
});
