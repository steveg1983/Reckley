import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import { toDecimal } from '../utils/decimal';

const mocks = vi.hoisted(() => ({ today: vi.fn(), history: vi.fn() }));
vi.mock('../utils/currency-decimal', async (original) => ({
  ...(await original<typeof import('../utils/currency-decimal')>()),
  getExchangeRatesWithProvenance: mocks.today
}));
vi.mock('../services/historicalRatesService', async (original) => ({
  ...(await original<typeof import('../services/historicalRatesService')>()),
  getHistoricalRates: mocks.history
}));

const { sumInOneCurrency, useRatesTo } = await import('./useRatesTo');

// Rates invented: units of each currency for one pound.
const answer = (source: string): unknown => ({
  rates: { GBP: 1, USD: 2, DKK: 8 },
  provenance: { source, asOf: new Date() }
});

describe('useRatesTo', () => {
  beforeEach(() => {
    mocks.today.mockResolvedValue(answer('ecb'));
    mocks.history.mockResolvedValue({
      rateOn: (_day: Date, currency: string) => (currency === 'GBP' ? 1 : currency === 'USD' ? 4 : null),
      provenance: null,
      unavailable: []
    });
  });
  afterEach(() => {
    vi.clearAllMocks();
  });

  it('asks for nothing when everything is already in the one currency', () => {
    const { result } = renderHook(() => useRatesTo(['GBP', 'GBP'], 'GBP'));
    expect(result.current.loading).toBe(false);
    expect(result.current.rateOf('GBP')?.toString()).toBe('1');
    expect(mocks.today).not.toHaveBeenCalled();
  });

  it('converts at today’s rates, into a currency that is not the pound too', async () => {
    const { result } = renderHook(() => useRatesTo(['DKK', 'GBP'], 'USD'));
    expect(result.current.loading).toBe(true);
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.rateOf('DKK')?.toString()).toBe('0.25');
    expect(result.current.rateOf('GBP')?.toString()).toBe('2');
    expect(result.current.basis).toBe('at today’s rates');
  });

  it('says when the rates are stored ones', async () => {
    mocks.today.mockResolvedValue(answer('fallback'));
    const { result } = renderHook(() => useRatesTo(['USD'], 'GBP'));
    await waitFor(() => expect(result.current.basis).toMatch(/could not be fetched/));
  });

  it('reads a past day at that day’s rates, never today’s', async () => {
    const { result } = renderHook(() => useRatesTo(['USD'], 'GBP', '2020-03-02'));
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.rateOf('USD')?.toString()).toBe('0.25');
    expect(result.current.basis).toMatch(/at the rates for .*2020/);
    expect(mocks.today).not.toHaveBeenCalled();
  });

  it('knows no rate when they cannot be loaded, and names what it could not add', async () => {
    mocks.today.mockRejectedValue(new Error('offline'));
    const { result } = renderHook(() => useRatesTo(['USD'], 'GBP'));
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.rateOf('USD')).toBeNull();
    const amounts = [{ currency: 'GBP', amount: toDecimal(5) }, { currency: 'USD', amount: toDecimal(7) }];
    expect(sumInOneCurrency(amounts, result.current.rateOf).missing).toEqual(['USD']);
  });
});
