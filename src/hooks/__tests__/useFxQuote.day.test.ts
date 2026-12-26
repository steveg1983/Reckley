import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';

const { mockToday, mockHistory } = vi.hoisted(() => ({ mockToday: vi.fn(), mockHistory: vi.fn() }));
vi.mock('../../utils/currency-decimal', async (original) => ({
  ...(await original<typeof import('../../utils/currency-decimal')>()),
  getExchangeRatesWithProvenance: mockToday
}));
vi.mock('../../services/historicalRatesService', async (original) => ({
  ...(await original<typeof import('../../services/historicalRatesService')>()),
  getHistoricalRates: mockHistory
}));

const { useFxQuote } = await import('../useFxQuote');
const { todayIsoDay } = await import('../../utils/futureDate');

const rateOf = (quote: ReturnType<typeof useFxQuote>): string | null =>
  quote.status === 'ready' ? quote.rate.toString() : null;

describe('useFxQuote on the day the money moved', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockToday.mockResolvedValue({ rates: { GBP: 1, USD: 1.25 }, provenance: { source: 'api', asOf: new Date() } });
    mockHistory.mockResolvedValue({
      rateOn: (_: Date, code: string) => (code === 'USD' ? 1.6 : code === 'GBP' ? 1 : null), provenance: null, unavailable: []
    });
  });

  it('answers a past day with that day’s rate, and today with today’s', async () => {
    const { result, rerender } = renderHook(({ day }) => useFxQuote('USD', 'GBP', day), {
      initialProps: { day: '2020-01-02' }
    });
    await waitFor(() => expect(rateOf(result.current)).toBe('0.625'));
    expect(mockToday).not.toHaveBeenCalled();

    rerender({ day: todayIsoDay() });
    await waitFor(() => expect(rateOf(result.current)).toBe('0.8'));
  });

  it('says there is none when that day has no rate, rather than offering today’s', async () => {
    const { result } = renderHook(() => useFxQuote('XXX', 'GBP', '2020-01-02'));
    await waitFor(() => expect(result.current.status).toBe('unavailable'));
    expect(mockToday).not.toHaveBeenCalled();
  });
});
