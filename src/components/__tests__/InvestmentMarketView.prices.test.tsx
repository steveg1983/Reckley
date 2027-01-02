import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { toDecimal } from '../../utils/decimal';
import type { InvestmentHolding } from '../../services/investments/holding';

vi.mock('../../hooks/useCurrencyDecimal', () => ({
  useCurrencyDecimal: () => ({ formatCurrency: (value: { toFixed: (dp: number) => string }) => `£${value.toFixed(2)}` })
}));

const { default: InvestmentMarketView } = await import('../InvestmentMarketView');

// Every holding invented.
const holding = (over: Partial<InvestmentHolding> = {}): InvestmentHolding => ({
  id: 'h-1',
  accountId: 'acct-1',
  symbol: 'ABC.L',
  name: 'Alphabet Soup',
  quantity: toDecimal(100),
  costBasis: toDecimal(1000),
  averageCost: toDecimal(10),
  currentPrice: toDecimal(11),
  marketValue: toDecimal(1100),
  currency: 'GBP',
  assetType: 'stock',
  purchaseDate: null,
  purchasePrice: null,
  lastUpdated: new Date(2026, 11, 24),
  notes: '',
  ...over
});

const NOTE = holding({ id: 'h-2', symbol: 'EXAMPLE 9.5% NOTE 32', lastUpdated: new Date(2026, 5, 1) });

const show = (holdings: InvestmentHolding[], errors?: Map<string, string>): void => {
  render(
    <InvestmentMarketView
      holdings={holdings}
      fallbackCurrency="GBP"
      onUpdateQuotes={vi.fn()}
      onOpenRegister={vi.fn()}
      isUpdating={false}
      symbolErrors={errors}
    />
  );
};

describe('InvestmentMarketView prices', () => {
  beforeEach(() => {
    // The shared setup may have pinned the date already; start from real time.
    vi.useRealTimers();
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 26, 9, 0));
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('names a live price more than a week old, above the table and on its row', () => {
    show([holding(), holding({ id: 'h-3', symbol: 'OLD.AS', lastUpdated: new Date(2026, 11, 6) })]);
    expect(screen.getByText('1 price is out of date').closest('p')).toHaveTextContent(/OLD\.AS.*net worth may be wrong/);
    // Once in the price column and once in the line a phone has instead of it.
    expect(screen.getAllByText('20 days old')).toHaveLength(2);
  });

  it('colours no gain as neither good nor bad', () => {
    show([holding({ currentPrice: toDecimal(10), marketValue: toDecimal(1000) })]);
    for (const figure of [...screen.getAllByText('£0.00'), ...screen.getAllByText('0.00%')]) {
      expect(figure.className).not.toMatch(/green|red/);
    }
  });

  it('gives no percentage on a cost of pennies', () => {
    show([holding({ costBasis: toDecimal('0.01') })]);
    expect(screen.getAllByText('+£1099.99')).toHaveLength(2);
    expect(screen.queryByText(/%/)).not.toBeInTheDocument();
  });

  it('says nothing when every live price is recent', () => {
    show([holding()]);
    expect(screen.queryByText(/out of date|days old/)).not.toBeInTheDocument();
  });

  it('says the person sets a price that has no ticker, and never calls it out of date', () => {
    show([holding(), NOTE]);
    expect(screen.getAllByText('You set this price')).toHaveLength(2);
    expect(screen.queryByText(/out of date|days old/)).not.toBeInTheDocument();
  });

  it('offers Update quotes only when something here has a live price', () => {
    show([NOTE]);
    expect(screen.queryByRole('button', { name: /update quotes/i })).not.toBeInTheDocument();
  });

  it('calls no price old where none are fetched, because the person sets them all', () => {
    render(
      <InvestmentMarketView
        holdings={[holding({ symbol: 'OLD.AS', lastUpdated: new Date(2026, 11, 6) })]}
        fallbackCurrency="GBP"
        onOpenRegister={vi.fn()}
        isUpdating={false}
      />
    );
    expect(screen.queryByRole('button', { name: /update quotes/i })).not.toBeInTheDocument();
    expect(screen.queryByText(/out of date|days old/)).not.toBeInTheDocument();
    expect(screen.getAllByText('You set this price')).toHaveLength(2);
    expect(screen.queryByText(/last fetched price/)).not.toBeInTheDocument();
  });

  it('says under the name what a phone has no columns for', () => {
    show([holding()]);
    const row = screen.getByRole('row', { name: /Alphabet Soup|ABC/ });
    const onPhone = [...row.querySelectorAll('.md\\:hidden')].map(line => line.textContent).join(' | ');
    expect(onPhone).toMatch(/100\.0000 units, average cost £10.*Price £11\.00.*\+£100\.00/);
  });

  it('prints a failure once, and says the last price is still used', () => {
    show([holding()], new Map([['ABC.L', "Couldn't fetch ABC.L: the price service is busy"]]));
    expect(
      screen.getByText("Couldn't fetch ABC.L: the price service is busy. The last price is still used.")
    ).toBeInTheDocument();
  });
});
