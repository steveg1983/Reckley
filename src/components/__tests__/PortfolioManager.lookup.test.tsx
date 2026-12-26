import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { PreferencesProvider } from '../../contexts/PreferencesContext';
import PortfolioManager from '../PortfolioManager';
import { configureStockPriceService, resetStockPriceService } from '../../services/stockPriceService';

/**
 * Picking a security when no price comes back.
 *
 * Entering a Toronto share whose quote failed left the form in pounds, saying
 * nothing, and an American depositary receipt was filed as "Other". Both facts
 * were in the lookup's own answer. Every name and code here is invented.
 */
const answer = (matches: unknown[]): void => {
  configureStockPriceService({
    getAuthToken: async () => 'tok',
    fetch: async (input: RequestInfo | URL) =>
      String(input).includes('quotes-search')
        ? new Response(JSON.stringify({ matches }))
        : new Response(JSON.stringify({ quotes: [{ symbol: 'x', error: 'no price' }] }))
  });
};

const openAndSearch = async (typed: string): Promise<void> => {
  render(
    <PreferencesProvider>
      <PortfolioManager holdings={[]} currency="GBP" fundingAccounts={[]} onAdd={vi.fn()} onEdit={vi.fn()} onDelete={vi.fn()} />
    </PreferencesProvider>
  );
  fireEvent.click(screen.getAllByRole('button', { name: /add.*holding/i })[0]);
  fireEvent.change(await screen.findByLabelText('Search for a stock, fund or ETF'), { target: { value: typed } });
};

describe('picking a security from the lookup', () => {
  beforeEach(() => resetStockPriceService());
  afterEach(() => resetStockPriceService());

  it('takes the currency from the listing when there is no quote', async () => {
    answer([{ symbol: 'RVM.TO', name: 'Rivermouth', exchange: 'TSX', type: 'Common Stock', currency: 'CAD' }]);
    await openAndSearch('Rivermouth');
    fireEvent.click(await screen.findByRole('button', { name: /RVM\.TO/ }));
    await waitFor(() => expect(screen.getByLabelText('Priced in')).toHaveValue('CAD'));
    // And it says why there is no price, rather than nothing at all.
    expect(await screen.findByText(/No answer for RVM\.TO\. You can still save it/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
  });

  it('calls a depositary receipt a share', async () => {
    answer([{ symbol: 'RVM', name: 'Rivermouth', exchange: 'NYSE', type: 'American Depositary Receipt', currency: 'USD' }]);
    await openAndSearch('Rivermouth');
    fireEvent.click(await screen.findByRole('button', { name: /RVM/ }));
    await waitFor(() => expect(screen.getByLabelText('Kind')).toHaveValue('stock'));
  });

  it('keeps the by-hand way inside the list, where a short list cannot cover it', async () => {
    answer([{ symbol: 'RVM', name: 'Rivermouth', exchange: 'NYSE', type: 'Common Stock' }]);
    await openAndSearch('Rivermouth');
    const byHand = await screen.findByRole('button', { name: /None of these\? Add “Rivermouth” by hand/ });
    expect(byHand.closest('ul')).toBe(screen.getByRole('button', { name: /RVM/ }).closest('ul'));
  });
});
