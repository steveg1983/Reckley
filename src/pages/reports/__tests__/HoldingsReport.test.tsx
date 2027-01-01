import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { toDecimal } from '../../../utils/decimal';
import type { UsePeriodResult } from '../../../hooks/usePeriod';
import type { InvestmentEvent } from '../../../services/investments/events';

const mocks = vi.hoisted(() => ({ rates: vi.fn(), events: vi.fn(), prices: vi.fn(), holdings: vi.fn() }));
vi.mock('@data', () => ({
  dataPort: {
    listAllInvestmentEvents: mocks.events,
    listAllInvestmentPrices: mocks.prices,
    listInvestments: mocks.holdings
  }
}));
vi.mock('../../../hooks/useHistoricalAccounts', () => ({ useHistoricalAccounts: () => [] }));
vi.mock('../../../contexts/PreferencesContext', () => ({ usePreferences: () => ({ currency: 'GBP' }) }));
vi.mock('../../../hooks/useRatesTo', async (original) => ({
  ...(await original<typeof import('../../../hooks/useRatesTo')>()),
  useRatesTo: mocks.rates
}));

const { default: HoldingsReport } = await import('../HoldingsReport');

const picker: UsePeriodResult = {
  period: 'custom',
  setPeriod: vi.fn(),
  customStart: '',
  customEnd: '',
  setCustomStart: vi.fn(),
  setCustomEnd: vi.fn(),
  range: { from: new Date(2020, 0, 1), to: new Date(2020, 2, 2) },
  inRange: () => true,
  isExplicit: true,
  applyDefaultPeriod: vi.fn(),
  applyArrivalPeriod: vi.fn()
};

// Every holding, price and rate invented.
const buy = (symbol: string, currency: string, amount: string): InvestmentEvent => ({
  id: symbol,
  accountId: `acct-${currency}`,
  symbol,
  securityName: symbol,
  date: '2020-01-10',
  kind: 'buy',
  quantity: '1',
  price: amount,
  fees: null,
  amount,
  currency,
  source: 'manual',
  splitFrom: null
});

describe('HoldingsReport across currencies', () => {
  beforeEach(() => {
    mocks.holdings.mockResolvedValue([]);
    mocks.events.mockResolvedValue([buy('KRONA', 'DKK', '700'), buy('STERLING', 'GBP', '100'), buy('UNPRICED', 'GBP', '40')]);
    mocks.prices.mockResolvedValue([
      { symbol: 'KRONA', date: '2020-02-01', price: '800', currency: 'DKK' },
      { symbol: 'STERLING', date: '2020-02-01', price: '120', currency: 'GBP' }
    ]);
    mocks.rates.mockReturnValue({
      loading: false,
      basis: 'at the rates for 2 March 2020',
      rateOf: (currency: string) => toDecimal(currency === 'GBP' ? '1' : '0.125')
    });
  });

  it('never says nothing was held when the holdings could not be read', async () => {
    mocks.events.mockRejectedValueOnce(new Error('offline'));
    render(<HoldingsReport picker={picker} />);
    expect(await screen.findByText("Your holdings couldn't be loaded")).toBeInTheDocument();
    expect(screen.queryByText(/Nothing was held/)).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText(/Everything in GBP/)).toBeInTheDocument();
  });

  it('adds up at the as-at day’s rates, and an unpriced holding is not a loss', async () => {
    render(<HoldingsReport picker={picker} />);
    const row = (await screen.findByText(/Everything in GBP/)).closest('tr');
    expect(row).toHaveTextContent('at the rates for 2 March 2020');
    // Cost 87.50 + 140, value 100 + 120, gain 12.50 + 20.
    expect(row).toHaveTextContent(/≈ £227\.50≈ £220\.00≈ £32\.50/);
    expect(mocks.rates).toHaveBeenCalledWith(expect.arrayContaining(['DKK', 'GBP']), 'GBP', '2020-03-02');
  });

  it('sorts by what each is worth in one currency', async () => {
    render(<HoldingsReport picker={picker} />);
    await screen.findByText(/Everything in GBP/);
    const names = within(screen.getAllByRole('rowgroup')[1]).getAllByRole('button').map((b) => b.textContent);
    expect(names).toEqual(['STERLING', 'KRONA', 'UNPRICED']);
  });

  it('sorts by name when asked', async () => {
    render(<HoldingsReport picker={picker} />);
    await screen.findByText(/Everything in GBP/);
    fireEvent.click(screen.getByRole('button', { name: 'Name' }));
    const names = within(screen.getAllByRole('rowgroup')[1]).getAllByRole('button').map((b) => b.textContent);
    expect(names).toEqual(['KRONA', 'STERLING', 'UNPRICED']);
  });

  it('gives no combined total when a rate is missing', async () => {
    mocks.rates.mockReturnValue({
      loading: false,
      basis: '',
      rateOf: (currency: string) => (currency === 'GBP' ? toDecimal(1) : null)
    });
    render(<HoldingsReport picker={picker} />);
    expect(await screen.findByText(/No combined total: there is no exchange rate for DKK/)).toBeInTheDocument();
    expect(screen.queryByText(/≈/)).not.toBeInTheDocument();
  });
});
