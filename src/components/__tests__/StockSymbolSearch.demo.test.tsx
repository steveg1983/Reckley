import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import StockSymbolSearch from '../StockSymbolSearch';
import {
  configureStockPriceService,
  resetStockPriceService,
  DEMO_HAS_NO_LIVE_PRICES,
} from '../../services/stockPriceService';

/**
 * The share search, in the public demo and out of it.
 *
 * Seen on a preview (1 Dec 2026): a demo visitor adding a holding was told
 * "Missing authentication token — try again in a moment", and after the
 * service learned to say the demo's own sentence, that sentence came out with
 * "— try again in a moment" still on the end. Trying again changes nothing in
 * a demo, and nothing has gone wrong.
 */
describe('StockSymbolSearch', () => {
  beforeEach(() => {
    resetStockPriceService();
  });

  afterEach(() => {
    window.history.replaceState({}, '', '/');
  });

  const type = (text: string): void => {
    fireEvent.change(screen.getByLabelText('Search for a stock, fund or ETF'), { target: { value: text } });
  };

  it('says the demo’s sentence plainly, asks no server, and still offers the hand-typed way', async () => {
    window.history.replaceState({}, '', '/investments?demo=true');
    const fetchMock = vi.fn();
    configureStockPriceService({ fetch: fetchMock, getAuthToken: async () => null });

    render(<StockSymbolSearch onSelect={vi.fn()} onManual={vi.fn()} />);
    type('VOD.L');

    const said = await screen.findByRole('status');
    expect(said).toHaveTextContent(DEMO_HAS_NO_LIVE_PRICES);
    expect(said.textContent).toBe(DEMO_HAS_NO_LIVE_PRICES);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Add “VOD.L” by hand/ })).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('keeps a real failure an alert, with the way to recover', async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ error: 'Symbol lookup is unavailable' }), { status: 503 }));
    configureStockPriceService({ fetch: fetchMock, getAuthToken: async () => 'tok' });

    render(<StockSymbolSearch onSelect={vi.fn()} />);
    type('VOD.L');

    expect(await screen.findByRole('alert')).toHaveTextContent('Symbol lookup is unavailable — try again in a moment.');
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });
});
