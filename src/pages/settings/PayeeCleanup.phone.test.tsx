/**
 * Payee cleanup on a phone.
 *
 * Five columns used to share about 300px there: every name was cut to three
 * letters and every total ran off the edge. One column holds them now, and the
 * orders the headings offered are a list. Every payee and figure is invented.
 */

import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup, within } from '@testing-library/react';
import PayeeCleanup from './PayeeCleanup';
import { __setAppContextValue, __resetAppContextValue } from '../../test/mocks/AppContextSupabase';
import type { Transaction } from '../../types';

vi.mock('../../hooks/useMediaQuery', async importOriginal => ({
  ...(await importOriginal<typeof import('../../hooks/useMediaQuery')>()),
  useIsMobileViewport: () => true,
}));

vi.mock('../../contexts/ToastContext', () => ({
  useToast: () => ({
    showToast: vi.fn(), showSuccess: vi.fn(), showError: vi.fn(),
    showWarning: vi.fn(), showInfo: vi.fn(), dismissToast: vi.fn(),
  }),
}));

vi.mock('../../hooks/useCurrencyDecimal', () => ({
  useCurrencyDecimal: () => ({
    formatCurrency: (amount: number) => `£${Number(amount).toFixed(2)}`,
    displayCurrency: 'GBP',
    getCurrencySymbol: () => '£',
    convert: vi.fn(), convertAndFormat: vi.fn(),
  }),
}));

const runOf = (count: number, description: string, amount: number): Transaction[] =>
  Array.from({ length: count }, (_, i) => ({
    id: `${description}-${i}`,
    description,
    date: new Date('2026-03-01'),
    amount,
    category: 'cat-1',
    accountId: 'acc-1',
    type: 'expense' as const,
  }));

const REGISTER = [
  ...runOf(3, 'APPLE GROVE STORES 22', -10),
  ...runOf(1, 'ZEBRA SUPPLIES 11', -300),
];

const rowOrder = (): (string | null)[] =>
  screen.getAllByLabelText(/^Select (APPLE|ZEBRA|NORTH)/).map(box => box.getAttribute('aria-label'));

afterEach(() => {
  cleanup();
  __resetAppContextValue();
});

describe('Payee cleanup on a phone', () => {
  it('says the count and the total under each name, with no other columns', () => {
    __setAppContextValue({ transactions: REGISTER });
    render(<PayeeCleanup />);

    expect(screen.getByText('3 transactions')).toBeInTheDocument();
    expect(screen.getByText('£30.00')).toBeInTheDocument();
    expect(screen.getByText('1 transaction')).toBeInTheDocument();
    expect(screen.queryByText('Looks like')).toBeNull();
    expect(screen.queryByRole('button', { name: /^Total/ })).toBeNull();
  });

  it('orders the list from one box, opening on the order a desktop opens on', () => {
    __setAppContextValue({ transactions: REGISTER });
    render(<PayeeCleanup />);

    const order = screen.getByRole('combobox', { name: 'Order by' });
    expect(within(order).getByRole('option', { name: 'Most transactions', selected: true })).toBeInTheDocument();
    expect(rowOrder()[0]).toBe('Select APPLE GROVE STORES 22');

    fireEvent.change(order, { target: { value: 'total desc' } });
    expect(rowOrder()[0]).toBe('Select ZEBRA SUPPLIES 11');
  });

  it('still lets one payee be left out of a suggestion', () => {
    __setAppContextValue({ transactions: [...runOf(2, 'NORTH CAFE 11', -5), ...runOf(1, 'NORTH CAFE 22', -5)] });
    render(<PayeeCleanup />);

    fireEvent.click(screen.getByRole('button', { name: /^NORTH CAFE/ }));
    expect(screen.getByRole('button', { name: 'Leave out NORTH CAFE 11 from the NORTH CAFE suggestion' })).toBeInTheDocument();
  });
});
