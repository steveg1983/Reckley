/** Pounds or pence, for a fund whose label is wrong. Every code and price is invented. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fundPriceDivisor } from '../../../api/_lib/fundPrice';
import { fetchQuote } from '../../../api/_lib/quotes';

describe('the unit of a fund price', () => {
  it('reads pounds labelled as pence as the pounds they are', () => {
    expect(fundPriceDivisor('2.55', 'GBp', ['2.5'])).toBe(1);
  });

  it('still divides a price that really is in pence, whatever its label', () => {
    expect(fundPriceDivisor('255', 'GBp', ['2.5'])).toBe(100);
    expect(fundPriceDivisor('255', 'GBP', ['2.5'])).toBe(100);
  });

  it('answers nothing when neither reading is near the last price', () => {
    expect(fundPriceDivisor('25', 'GBp', ['2.5'])).toBeNull();
    expect(fundPriceDivisor('0.02', 'GBp', ['2.5'])).toBeNull();
  });

  it('answers nothing when the prices held disagree, or there are none', () => {
    expect(fundPriceDivisor('2.55', 'GBp', ['2.5', '250'])).toBeNull();
    expect(fundPriceDivisor('2.55', 'GBp', [])).toBeNull();
    expect(fundPriceDivisor('2.55', 'GBp', ['0'])).toBeNull();
  });

  it('never divides a currency that has no pence', () => {
    expect(fundPriceDivisor('2.55', 'EUR', ['2.5'])).toBe(1);
    expect(fundPriceDivisor('255', 'EUR', ['2.5'])).toBeNull();
  });
});

describe('fetching a fund', () => {
  const FUND = '0P0000AAAA.L';
  const asked: string[] = [];
  const answering = (close: string) => async (url: string): Promise<Response> => {
    asked.push(new URL(url).hostname);
    return url.includes('twelvedata')
      ? new Response(JSON.stringify({
          symbol: '0P0000AAAA', close, previous_close: '2.52', currency: 'GBp', datetime: '2026-03-02'
        }))
      : new Response('', { status: 429 });
  };

  beforeEach(() => { asked.length = 0; vi.stubEnv('TWELVE_DATA_API_KEY', 'k'); });
  afterEach(() => { vi.unstubAllEnvs(); });

  it('takes Twelve Data\'s price, in pounds, when it fits the last one', async () => {
    expect(await fetchQuote(FUND, answering('2.55'), new Map([[FUND, ['2.5']]]))).toEqual({
      symbol: FUND, price: '2.55', previousClose: '2.52', currency: 'GBP', asOf: '2026-03-02T00:00:00.000Z'
    });
  });

  it('gives no price rather than one that does not fit', async () => {
    expect(await fetchQuote(FUND, answering('25'), new Map([[FUND, ['2.5']]]))).toHaveProperty('error');
    expect(asked[0]).toBe('api.twelvedata.com');
  });

  it('does not ask Twelve Data about a fund with no price held', async () => {
    expect(await fetchQuote(FUND, answering('2.55'))).toHaveProperty('error');
    expect(asked).not.toContain('api.twelvedata.com');
  });
});
