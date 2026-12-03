import React from 'react';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import BalanceForecastPanel from './BalanceForecastPanel';
import { __resetAppContextValue, __setAppContextValue } from '../../test/mocks/AppContextSupabase';
import type { Account } from '../../types';
import type { ExpectedItem, ExpectedItems } from '../../utils/expectedItems';

/**
 * The Forecast tab's second line: the forecast with estimated interest, on a
 * loan whose interest is added as it goes. The line itself is
 * utils/forecastInterestLine's and is tested there; this is that it is drawn,
 * named "about" and captioned, only where it should be, and that the main
 * line's own readings are untouched by it. Every figure invented.
 */

vi.mock('recharts', async importOriginal => {
  const actual = await importOriginal<typeof import('recharts')>();
  return {
    ...actual,
    ResponsiveContainer: ({ children }: { children: React.ReactElement<{ width?: number; height?: number }> }) =>
      React.cloneElement(children, { width: 800, height: 400 }),
  };
});
vi.mock('../../hooks/useCurrencyDecimal', () => ({
  useCurrencyDecimal: () => ({ formatCurrency: (amount: number) => `£${amount.toFixed(2)}` }),
}));
vi.mock('../../hooks/usePendingAtBank', () => ({ usePendingAtBank: () => null }));
// Its say and entry controls are tested with it; they need the toast provider and the store.
vi.mock('./ExpectedItemControls', () => ({ default: () => null }));
vi.mock('../../utils/futureDate', async importOriginal => ({
  ...(await importOriginal<typeof import('../../utils/futureDate')>()),
  todayIsoDay: () => '2026-12-03',
}));

let expected: ExpectedItems;
vi.mock('../../hooks/useExpectedItems', () => ({ useExpectedItems: () => expected }));

const repayment: ExpectedItem = {
  key: 'item:item-1', source: 'hand', accountId: 'acc-loan', date: '2027-01-10', label: 'Loan repayment',
  amount: 300, direction: 'in', patternKey: null, itemId: 'item-1', kind: 'payment', counterpartAccountId: null,
  cadence: 'monthly', cadenceLabel: 'monthly', about: false, state: 'upcoming', say: null, changedFrom: null,
};

const loan: Account = {
  id: 'acc-loan', name: 'Synthetic Loan', type: 'loan', balance: -5000, openingBalance: -5000,
  currency: 'GBP', institution: '', lastUpdated: new Date('2026-12-01'), interestRate: 12,
};

const show = (account: Account) => {
  __setAppContextValue({ accounts: [account], transactions: [] });
  return render(<MemoryRouter><BalanceForecastPanel initialAccountId={account.id} /></MemoryRouter>);
};

beforeEach(() => {
  expected = { expected: [repayment], dropped: [], skipped: [], metDifferently: [], patternCount: 0, handMadeCount: 1 };
});

afterEach(() => {
  __resetAppContextValue();
});

describe('BalanceForecastPanel: the line with estimated interest', () => {
  it('is named, worded "about" and captioned as an estimate on a loan with a rate', () => {
    show(loan);
    const caption = screen.getByTestId('forecast-interest-line');
    expect(caption).toHaveTextContent('With estimated interest (about):');
    // The interest itself, not the balance again: over a short horizon the two lines sit almost on each other.
    expect(caption).toHaveTextContent(/about £\d[\d,.]* of interest by /);
    expect(caption).toHaveTextContent('The dotted line adds interest at the 12% a year you entered, charged monthly. It is an estimate and is not in any balance.');
  });

  it('leaves the main line alone: the lowest point is the forecast without interest', () => {
    show(loan);
    // Opening -5,000, one payment of 300 in: the worst point is today's -5,000.
    expect(screen.getByTestId('forecast-lowest')).toHaveTextContent('Lowest forecast: £-5000.00');
  });

  it('is not drawn where interest was added at the start, where no rate is said, or on other accounts', () => {
    for (const account of [
      { ...loan, interestMethod: 'added' as const },
      { ...loan, interestRate: null },
      { ...loan, interestRate: 0 },
      { ...loan, type: 'current' as const, interestRate: 12 },
    ]) {
      const view = show(account);
      expect(screen.queryByTestId('forecast-interest-line')).not.toBeInTheDocument();
      view.unmount();
    }
  });
});
