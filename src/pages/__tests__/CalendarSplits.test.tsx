import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import Calendar from '../Calendar';

/**
 * A split holds no category itself, so the day list filed every one of them
 * under "not yet filed". Every figure is invented.
 */

vi.mock('../../contexts/AppContextSupabase', () => ({
  useApp: () => ({
    transactions: [
      { id: 'shop', date: new Date(), amount: -30, type: 'expense', description: 'Big shop', accountId: 'a', category: '', isSplit: true },
      { id: 'both', date: new Date(), amount: -50, type: 'expense', description: 'Cash and a charge', accountId: 'a', category: '', isSplit: true },
      { id: 'refund', date: new Date(), amount: 8, type: 'income', description: 'Money back', accountId: 'a', category: 'food' },
      { id: 'value', date: new Date(), amount: 10, type: 'income', description: 'House value', accountId: 'a', category: 'reval' },
    ],
    accounts: [
      { id: 'a', name: 'Everyday', type: 'current', balance: 0, openingBalance: 0, currency: 'GBP' },
      { id: 'b', name: 'Wallet', type: 'cash', balance: 0, openingBalance: 0, currency: 'GBP' },
    ],
    transactionSplits: [
      { id: 's1', transactionId: 'shop', category: 'food', amount: -20, sortOrder: 0 },
      { id: 's2', transactionId: 'shop', category: 'garden', amount: -10, sortOrder: 1 },
      { id: 's3', transactionId: 'both', category: 'food', amount: -5, sortOrder: 0 },
      { id: 's4', transactionId: 'both', category: 'transfer-out', amount: -45, sortOrder: 1, transferAccountId: 'b' },
    ],
    categories: [
      { id: 'food', name: 'Food', type: 'expense', level: 'detail' },
      { id: 'garden', name: 'Garden', type: 'expense', level: 'detail' },
      { id: 'reval', name: 'Value change', type: 'both', level: 'detail', isRevaluationCategory: true },
    ],
    suggestionDismissals: [],
  }),
}));

vi.mock('../../hooks/useCurrencyDecimal', () => ({
  useCurrencyDecimal: () => ({ displayCurrency: 'GBP', formatCurrency: (amount: number) => `£${Number(amount).toFixed(2)}` }),
}));

describe('Calendar, a day with split payments', () => {
  it('names each split and calls none of them unfiled', () => {
    render(<MemoryRouter initialEntries={['/calendar?view=day']}><Calendar /></MemoryRouter>);
    const day = within(screen.getByLabelText('Day by transaction'));

    expect(day.getByText(/Split: Food, Garden/)).toBeInTheDocument();
    expect(day.getByText('Split between more than one kind')).toBeInTheDocument();
    expect(day.getByText(/Split: Food, Transfer > Wallet/)).toBeInTheDocument();
    expect(day.getByText('Revaluation')).toBeInTheDocument();
    expect(day.queryByText(/not yet filed/)).not.toBeInTheDocument();
  });
});

describe('Calendar, a week by category', () => {
  it('takes a refund off its category, and opens on the payments that figure comes to', () => {
    render(<MemoryRouter initialEntries={['/calendar?view=week']}><Calendar /></MemoryRouter>);
    // Food: 20 and 5 inside two splits, less 8 back.
    const food = within(screen.getByLabelText('Week by category')).getByRole('button', { name: /^Food/ });
    expect(food).toHaveTextContent('£-17.00');

    fireEvent.click(food);
    const opened = within(screen.getByRole('dialog'));
    for (const name of ['Big shop', 'Cash and a charge', 'Money back']) {
      expect(opened.getByText(name)).toBeInTheDocument();
    }
  });
});
