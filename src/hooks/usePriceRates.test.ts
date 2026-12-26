import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import { usePriceRates } from './usePriceRates';
import { __resetHistoricalRatesForTests } from '../services/historicalRatesService';

const position = [{ symbol: 'ACME', currency: 'GBP' }];
const inDollars = [{ symbol: 'ACME', date: '2024-07-10', price: '100', currency: 'USD' }];
const inPounds = [{ symbol: 'ACME', date: '2024-07-10', price: '100', currency: 'GBP' }];
const fetchMock = vi.fn();

describe('usePriceRates', () => {
  beforeEach(async () => {
    await __resetHistoricalRatesForTests();
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
  });

  it('asks for the days needed and turns dollars into pounds', async () => {
    fetchMock.mockResolvedValue({ ok: true, json: async () => ({ rates: { '2024-07-10': { USD: 1.25 } } }) });
    const { result } = renderHook(() => usePriceRates(position, inDollars));

    expect(result.current).toBeNull();
    await waitFor(() => expect(result.current).not.toBeNull());
    expect(result.current?.('USD', 'GBP', '2024-07-10')?.toString()).toBe('0.8');
    expect(String(fetchMock.mock.calls[0]?.[0])).toContain('2024-07-10..');
  });

  it('answers null for a currency it could not get, never one for one', async () => {
    fetchMock.mockResolvedValue({ ok: false });
    const { result } = renderHook(() => usePriceRates(position, inDollars));

    await waitFor(() => expect(result.current).not.toBeNull());
    expect(result.current?.('USD', 'GBP', '2024-07-10')).toBeNull();
  });

  it('fetches nothing for a ledger in one currency', () => {
    const { result } = renderHook(() => usePriceRates(position, inPounds));
    expect(result.current).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
