import React from 'react';
import { describe, it, expect, afterEach, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { PreferencesProvider } from '../../../contexts/PreferencesContext';
import { ToastProvider } from '../../../contexts/ToastContext';
import { __setAppContextValue, __resetAppContextValue } from '../../../test/mocks/AppContextSupabase';
import RecurringCommitmentsReport from '../RecurringCommitmentsReport';
import type { Account, Transaction } from '../../../types';

/**
 * A dollar subscription is a dollar subscription. Until 30 Dec 2026 its row
 * said pounds and the total added it in as pounds. Every payee is invented.
 */
let rates: Record<string, number> = {};
vi.mock('../../../utils/currency-decimal', async importOriginal => ({
  ...(await importOriginal<typeof import('../../../utils/currency-decimal')>()),
  getExchangeRatesWithProvenance: async () => ({ rates, provenance: { source: 'live', updatedAt: null } }),
}));

const account = (id: string, currency: string): Account => ({
  id, name: id, type: 'current', balance: 0, currency, lastUpdated: new Date(), openingBalance: 0, isActive: true,
});

const monthly = (description: string, amount: number, accountId: string): Transaction[] => {
  const now = new Date();
  return Array.from({ length: 12 }, (_, i) => ({
    id: `${accountId}-${i}`, accountId, description, amount: -amount,
    date: new Date(now.getFullYear(), now.getMonth() - i, 1), type: 'expense' as const, category: 'cat-x',
  }));
};

const show = (): void => {
  __setAppContextValue({
    accounts: [account('Pounds', 'GBP'), account('Dollars', 'USD')],
    transactions: [...monthly('Northgate Gym', 10, 'Pounds'), ...monthly('Example Cloud', 20, 'Dollars')],
    isLoading: false,
    suggestionDismissals: [],
    suggestionDismissalsStatus: 'ready',
    dismissSuggestion: vi.fn(async () => {}),
    restoreSuggestion: vi.fn(async () => {}),
  });
  render(
    <MemoryRouter><PreferencesProvider><ToastProvider><RecurringCommitmentsReport /></ToastProvider></PreferencesProvider></MemoryRouter>
  );
};

describe('recurring payments in another currency', () => {
  afterEach(() => { __resetAppContextValue(); });

  it('shows the row in dollars and adds it to the total at the rate', async () => {
    rates = { GBP: 1, USD: 2 };
    show();
    expect(await screen.findByTestId('recurring-currency-note')).toHaveTextContent(/today’s rates/);
    const page = document.body.textContent ?? '';
    expect(page).toContain('$240.00');
    // £120 a year, and $240 at two dollars to the pound.
    expect(page).toContain('£240.00');
    expect(page).not.toContain('£360.00');
  });

  it('leaves it out of the total, by name, when there is no rate', async () => {
    rates = { GBP: 1 };
    show();
    expect(await screen.findByTestId('recurring-currency-note')).toHaveTextContent('Payments in USD are left out of the totals');
    expect(document.body.textContent).not.toContain('£360.00');
  });
});

describe('a regular payment in an account that has been closed', () => {
  afterEach(() => { __resetAppContextValue(); });

  it('has stopped: it is in no total, and it is still on the page', async () => {
    rates = { GBP: 1 };
    __setAppContextValue({
      accounts: [account('Pounds', 'GBP')],
      transactions: [...monthly('Northgate Gym', 10, 'Pounds'), ...monthly('Old Magazine', 30, 'Closed one')],
      isLoading: false,
      suggestionDismissals: [],
      suggestionDismissalsStatus: 'ready',
      dismissSuggestion: vi.fn(async () => {}),
      restoreSuggestion: vi.fn(async () => {}),
    });
    render(
      <MemoryRouter><PreferencesProvider><ToastProvider><RecurringCommitmentsReport /></ToastProvider></PreferencesProvider></MemoryRouter>
    );

    const row = (await screen.findByText('Old Magazine')).closest('li');
    expect(row).toHaveTextContent('account closed');
    expect(row).not.toHaveTextContent('next expected');
    const page = document.body.textContent ?? '';
    // £120 a year from the open account; not £480 with the closed one's.
    expect(page).toContain('£120.00');
    expect(page).not.toContain('£480.00');
  });
});
