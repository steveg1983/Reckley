import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { toDecimal } from '../../utils/decimal';
import { HoldingPartlySavedError } from '../../services/investments/bulkHoldings';
import type { Account } from '../../types';

const { mockFetchQuotes, mockRecordPrice, mockRates } = vi.hoisted(() => ({
  mockFetchQuotes: vi.fn(), mockRecordPrice: vi.fn(), mockRates: vi.fn()
}));
vi.mock('@data', () => ({ dataPort: { recordInvestmentPrice: mockRecordPrice } }));
vi.mock('../../services/stockPriceService', async (original) => ({
  ...(await original<typeof import('../../services/stockPriceService')>()),
  fetchQuotes: mockFetchQuotes
}));
vi.mock('../../services/historicalRatesService', () => ({ getHistoricalRates: mockRates }));

const { default: AddHoldingsModal } = await import('../AddHoldingsModal');

// Every security and figure here is invented.
const quote = (symbol: string, currency: string, price: number) => ({
  symbol, currency, price: toDecimal(price), name: `${symbol} plc`,
  previousClose: null, change: null, changePercent: null, asOf: new Date(2026, 0, 2)
});

const CASH: Account = {
  id: 'cash', name: 'Portfolio cash', type: 'investment', currency: 'GBP', balance: 0, openingBalance: 0, lastUpdated: new Date()
};

const onSave = vi.fn();
const onSaved = vi.fn();

const review = async (lines: string, canLookUpShares = true): Promise<void> => {
  render(
    <AddHoldingsModal
      account={{ name: 'Fund ISA', currency: 'GBP' }}
      holdings={[]}
      fundingAccounts={[CASH]}
      onSave={onSave}
      onSaved={onSaved}
      onClose={vi.fn()}
      canLookUpShares={canLookUpShares}
    />
  );
  fireEvent.change(screen.getByLabelText(/Lines copied/), {
    target: { value: `Name\tTicker\tUnits\tTotal cost\tDate bought\tPrice\n${lines}` }
  });
  fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
  fireEvent.click(screen.getByRole('button', { name: 'Check the lines' }));
};

describe('AddHoldingsModal', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    onSave.mockResolvedValue(undefined);
    mockRecordPrice.mockResolvedValue(undefined);
    mockRates.mockResolvedValue({ rateOn: (_: Date, code: string) => (code === 'USD' ? 1.25 : 1), provenance: null, unavailable: [] });
    mockFetchQuotes.mockResolvedValue({
      quotes: new Map([['ABC.L', quote('ABC.L', 'GBP', 11)], ['XYZ', quote('XYZ', 'USD', 20)]]),
      errors: new Map()
    });
  });

  it('saves a share, one priced abroad and one with no ticker, each through the page’s writer', async () => {
    await review([
      'Alphabet Soup\tABC.L\t100\t1000\t2020-04-03\t11',
      'Dollar Stew\tXYZ\t10\t160\t2020-04-03\t20',
      'Example 9% note\t\t50\t500\t2020-04-03\t12.5'
    ].join('\n'));
    fireEvent.click(await screen.findByRole('button', { name: 'Add 3 holdings' }));
    await screen.findByText('3 holdings added.');

    expect(onSave).toHaveBeenCalledTimes(3);
    const [values, purchase] = onSave.mock.calls[1];
    // £160 at $1 = £0.80 is $200, so $20 a unit.
    expect(values.currency).toBe('USD');
    expect(values.averageCost.toString()).toBe('20');
    expect(purchase.accountCost.toString()).toBe('160');
    expect(purchase.fx).toMatchObject({ from: 'USD', to: 'GBP', source: 'api' });
    expect(purchase.fundingAccountId).toBeNull();
    // Only the one with no live price takes the table's price.
    expect(mockRecordPrice).toHaveBeenCalledTimes(1);
    expect(mockRecordPrice.mock.calls[0][0]).toMatchObject({ symbol: 'EXAMPLE 9% NOTE', price: '12.5', currency: 'GBP' });
    expect(onSaved).toHaveBeenCalledWith(['ABC.L', 'XYZ', 'EXAMPLE 9% NOTE']);
  });

  it('keeps a line that failed, and never offers again one that is already in', async () => {
    onSave
      .mockRejectedValueOnce(new Error('The connection dropped.'))
      .mockRejectedValueOnce(new HoldingPartlySavedError('The holding was saved, but not its transfer.'));
    await review('Alphabet Soup\tABC.L\t100\t1000\t2020-04-03\t\nExample 9% note\t\t50\t500\t2020-04-03\t');
    fireEvent.click(await screen.findByRole('button', { name: 'Add 2 holdings' }));

    expect(await screen.findByText('The connection dropped.')).toBeInTheDocument();
    expect(screen.getByText(/Example 9% note: The holding was saved, but not its transfer/)).toBeInTheDocument();
    expect(await screen.findByRole('button', { name: 'Add 1 holding' })).toBeEnabled();
    expect(onSaved).toHaveBeenCalledWith(['EXAMPLE 9% NOTE']);
  });

  it('asks for the currency when a ticker could not be looked up, and warns when prices are far apart', async () => {
    mockFetchQuotes.mockResolvedValue({
      quotes: new Map([['ABC.L', quote('ABC.L', 'GBP', 11)]]),
      errors: new Map([['XYZ', "Couldn't fetch XYZ: the price service is busy"]])
    });
    await review('Alphabet Soup\tABC.L\t100\t1000\t2020-04-03\t1100\nDollar Stew\tXYZ\t10\t160\t2020-04-03\t');
    expect(await screen.findByText('Choose the currency it is priced in.')).toBeInTheDocument();
    expect(screen.getByText(/Check this is the right one/)).toBeInTheDocument();
  });

  it('asks nobody for a price where there are none to ask for, and keeps the typed one', async () => {
    await review('Alphabet Soup\tABC.L\t100\t1000\t2020-04-03\t11', false);
    expect(screen.getByText('Choose the currency it is priced in.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Find the ticker/ })).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Priced in'), { target: { value: 'GBP' } });
    expect(screen.getByText('No live price: you set its price.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Add 1 holding' }));
    await screen.findByText('1 holding added.');

    expect(mockFetchQuotes).not.toHaveBeenCalled();
    expect(mockRecordPrice.mock.calls[0][0]).toMatchObject({ symbol: 'ABC.L', price: '11', currency: 'GBP' });
  });

  it('asks once for a currency several ticker lines are missing, and a line can still differ', async () => {
    await review('Alphabet Soup\tABC.L\t100\t1000\t2020-04-03\t11\nDollar Stew\tXYZ\t10\t160\t2020-04-03\t20', false);
    expect(screen.getAllByText('Choose the currency it is priced in.')).toHaveLength(2);
    fireEvent.change(screen.getByLabelText('Priced in, for tickers with no currency'), { target: { value: 'GBP' } });
    expect(screen.queryByText('Choose the currency it is priced in.')).not.toBeInTheDocument();
    fireEvent.change(screen.getAllByLabelText('Priced in')[1], { target: { value: 'USD' } });
    fireEvent.click(await screen.findByRole('button', { name: 'Add 2 holdings' }));
    await screen.findByText('2 holdings added.');
    expect(onSave.mock.calls.map(([values]) => values.currency)).toEqual(['GBP', 'USD']);
  });

  it('does not ask for a shared currency when the exchange has said', async () => {
    await review('Alphabet Soup\tABC.L\t100\t1000\t2020-04-03\t11\nDollar Stew\tXYZ\t10\t160\t2020-04-03\t20');
    await screen.findByRole('button', { name: 'Add 2 holdings' });
    expect(screen.queryByLabelText('Priced in, for tickers with no currency')).not.toBeInTheDocument();
  });

  it('takes the cost from the portfolio’s cash when asked', async () => {
    await review('Alphabet Soup\tABC.L\t100\t1000\t2020-04-03\t');
    fireEvent.change(screen.getByLabelText('Paid from'), { target: { value: 'cash' } });
    fireEvent.click(await screen.findByRole('button', { name: 'Add 1 holding' }));
    await waitFor(() => expect(onSave).toHaveBeenCalled());
    const [, purchase] = onSave.mock.calls[0];
    expect(purchase.fundingAccountId).toBe('cash');
    expect(purchase.totalPaid.toString()).toBe('1000');
  });
});
