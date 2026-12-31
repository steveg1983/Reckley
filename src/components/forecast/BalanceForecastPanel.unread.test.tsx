import React from 'react';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import BalanceForecastPanel from './BalanceForecastPanel';
import { __resetAppContextValue, __setAppContextValue } from '../../test/mocks/AppContextSupabase';
import type { Account } from '../../types';

/** What the Forecast tab says before it knows what is expected. Every figure invented. */

vi.mock('../../hooks/useCurrencyDecimal', () => ({
  useCurrencyDecimal: () => ({ formatCurrency: (amount: number) => `£${amount.toFixed(2)}` }),
}));
vi.mock('../../hooks/usePendingAtBank', () => ({ usePendingAtBank: () => null }));

const account: Account = {
  id: 'acc', name: 'Synthetic Current', type: 'current', balance: 100, openingBalance: 100,
  currency: 'GBP', institution: '', lastUpdated: new Date('2026-12-01'),
};

const show = (answers: string, plans: string): void => {
  __setAppContextValue({
    accounts: [account], transactions: [], suggestionDismissals: [], suggestionDismissalsStatus: answers,
    expectedPlans: { items: [], says: [] }, expectedPlansStatus: plans,
  });
  render(<MemoryRouter><BalanceForecastPanel /></MemoryRouter>);
};

afterEach(() => { __resetAppContextValue(); });

describe('BalanceForecastPanel with nothing expected', () => {
  it('says none are confirmed only once both lists are read', () => {
    show('ready', 'ready');
    expect(screen.getByTestId('forecast-no-patterns')).toBeInTheDocument();
  });

  it.each([['error', 'ready'], ['ready', 'error']])('does not claim it when a list failed (%s, %s)', (answers, plans) => {
    show(answers, plans);
    expect(screen.queryByTestId('forecast-no-patterns')).not.toBeInTheDocument();
    expect(screen.getByText('This forecast could not be loaded.')).toBeInTheDocument();
  });

  it('waits while a list is on its way', () => {
    show('loading', 'ready');
    expect(screen.getByText('Loading…')).toBeInTheDocument();
  });
});
