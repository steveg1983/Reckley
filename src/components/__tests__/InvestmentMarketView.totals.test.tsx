import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { toDecimal, type DecimalInstance } from '../../utils/decimal';
import type { InvestmentHolding } from '../../services/investments/holding';

const mocks = vi.hoisted(() => ({ rates: vi.fn() }));
vi.mock('../../hooks/useCurrencyDecimal', () => ({
  useCurrencyDecimal: () => ({
    displayCurrency: 'GBP',
    formatCurrency: (value: { toFixed: (dp: number) => string }, currency?: string) => `${currency} ${value.toFixed(2)}`
  })
}));
vi.mock('../../hooks/useRatesTo', async (original) => ({
  ...(await original<typeof import('../../hooks/useRatesTo')>()),
  useRatesTo: mocks.rates
}));

const { default: InvestmentMarketView } = await import('../InvestmentMarketView');

// Every holding and rate invented.
const holding = (id: string, currency: string, value: number | null): InvestmentHolding => ({
  id,
  accountId: 'acct-1',
  symbol: id,
  name: id,
  quantity: toDecimal(1),
  costBasis: toDecimal(50),
  averageCost: toDecimal(50),
  currentPrice: value === null ? null : toDecimal(value),
  marketValue: value === null ? null : toDecimal(value),
  currency,
  assetType: 'stock',
  purchaseDate: null,
  purchasePrice: null,
  lastUpdated: new Date(),
  notes: ''
});
const answer = (usd: DecimalInstance | null, loading = false): void => {
  mocks.rates.mockReturnValue({
    loading,
    basis: 'at today’s rates',
    rateOf: (currency: string) => (currency === 'GBP' ? toDecimal(1) : usd)
  });
};
const show = (...holdings: InvestmentHolding[]): void => {
  render(
    <InvestmentMarketView holdings={holdings} fallbackCurrency="GBP" onUpdateQuotes={vi.fn()} onOpenRegister={vi.fn()} isUpdating={false} />
  );
};

describe('InvestmentMarketView across currencies', () => {
  afterEach(() => {
    vi.clearAllMocks();
  });

  it('adds everything up in one currency, marked as approximate', () => {
    answer(toDecimal('0.5'));
    show(holding('AAA', 'GBP', 100), holding('BBB', 'USD', 80), holding('CCC', 'USD', null));
    expect(screen.getByText('≈ GBP 140.00')).toBeInTheDocument();
    expect(screen.getByText(/Everything in GBP/)).toHaveTextContent('at today’s rates, excludes 1 with no price');
  });

  it('gives no total, and says why, when a rate is missing', () => {
    answer(null);
    show(holding('AAA', 'GBP', 100), holding('BBB', 'USD', 80));
    expect(screen.getByText(/No combined total: there is no exchange rate for USD/)).toBeInTheDocument();
    expect(screen.queryByText(/≈/)).not.toBeInTheDocument();
  });

  it('says nothing while the rates load, or when there is one currency', () => {
    answer(null, true);
    show(holding('AAA', 'GBP', 100), holding('BBB', 'USD', 80));
    answer(null);
    show(holding('DDD', 'GBP', 100));
    expect(screen.queryByText(/combined total|Everything in/)).not.toBeInTheDocument();
  });
});
