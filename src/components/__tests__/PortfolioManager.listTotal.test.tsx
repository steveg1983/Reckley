import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import { PreferencesProvider } from '../../contexts/PreferencesContext';
import PortfolioManager from '../PortfolioManager';
import { toDecimal } from '../../utils/decimal';
import type { InvestmentHolding } from '../../services/investments/holding';

/**
 * The list's total adds pounds to dollars only through a rate. With none it used
 * to add the dollars in as pounds, and said "at today's rate" beside the figure.
 */

let dollarRate: number | null = null;
vi.mock('../../hooks/useRatesTo', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../hooks/useRatesTo')>()),
  useRatesTo: () => ({
    loading: false,
    basis: 'at today\u2019s rates',
    rateOf: (currency: string) =>
      currency === 'GBP' ? toDecimal(1) : dollarRate === null ? null : toDecimal(dollarRate)
  })
}));

const holding = (symbol: string, currency: string, cost: number): InvestmentHolding => ({
  id: symbol,
  accountId: 'dealing',
  symbol,
  name: symbol,
  quantity: toDecimal(10),
  costBasis: toDecimal(cost),
  averageCost: toDecimal(cost).dividedBy(10),
  currentPrice: null,
  marketValue: null,
  currency,
  assetType: 'stock',
  purchaseDate: null,
  purchasePrice: null,
  lastUpdated: null,
  notes: ''
});

const renderList = (): void => {
  render(
    <PreferencesProvider>
      <PortfolioManager
        holdings={[holding('AAA', 'GBP', 1000), holding('BBB', 'USD', 500)]}
        currency="GBP"
        fundingAccounts={[]}
        onAdd={vi.fn()}
        onEdit={vi.fn()}
        onDelete={vi.fn()}
      />
    </PreferencesProvider>
  );
};

describe('the holdings list, in two currencies', () => {
  beforeEach(() => { dollarRate = null; });

  it('converts, and says at which rates', () => {
    dollarRate = 0.8;
    renderList();
    expect(screen.getByText(/1,400\.00/)).toBeInTheDocument();
    expect(screen.getByText(/in GBP, at today/)).toBeInTheDocument();
  });

  it('gives no total when a currency has no rate, and names it', () => {
    renderList();
    expect(screen.getByText('no exchange rate for USD, so no total')).toBeInTheDocument();
    expect(screen.queryByText(/1,500\.00/)).toBeNull();
  });
});
