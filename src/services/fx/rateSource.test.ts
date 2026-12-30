import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { countOnlyWhatConverts, datedFactors } from '../../hooks/useFlowConvert';
import { getExchangeRatesWithProvenance, provenanceFor } from '../../utils/currency-decimal';
import { toDecimal } from '../../utils/decimal';
import { getHistoricalRates, __resetHistoricalRatesForTests } from '../historicalRatesService';
import { installRateSource, saveEnteredRates, type RateSource } from './rateSource';

// The suite's clock stands at January 2025, so every day here is before it.
const day = (text: string): Date => new Date(`${text}T12:00:00`);
const usd = (from: string, perPound: string) => ({ currency: 'USD', day: from, perPound });

let linked = false;
const asked = {
  latest: vi.fn(() => Promise.resolve<Record<string, number> | null>({ GBP: 1, USD: 1.5, AED: 5 })),
  latestReference: vi.fn(() => Promise.resolve<Record<string, number> | null>({ USD: 1.4 })),
  history: vi.fn(() => Promise.resolve<Record<string, Record<string, number>> | null>({ '2024-01-05': { USD: 1.4 } }))
};
const source: RateSource = { isLinked: () => Promise.resolve(linked), ...asked };
const nothingAsked = (): void => Object.values(asked).forEach(ask => expect(ask).not.toHaveBeenCalled());

beforeEach(async () => {
  linked = false;
  Object.values(asked).forEach(ask => ask.mockClear());
  saveEnteredRates([]);
  await __resetHistoricalRatesForTests();
  installRateSource(source);
});
afterEach(() => {
  saveEnteredRates([]);
  installRateSource(null);
});

describe('with the link off', () => {
  it('asks for nothing, and says there is no rate', async () => {
    const history = await getHistoricalRates(['USD'], day('2024-01-01'), day('2024-03-01'));
    expect(history.unavailable).toEqual(['USD']);
    expect(history.provenance).toBeNull();
    const { provenance } = await getExchangeRatesWithProvenance();
    expect(provenance).toMatchObject({ source: 'fallback', linkOff: true });
    nothingAsked();
  });

  it('uses each entered rate from its day until the next, and the first before it', async () => {
    saveEnteredRates([usd('2024-02-01', '1.3'), usd('2024-01-10', '1.2')]);
    const { rateOn, provenance, unavailable } = await getHistoricalRates(['USD', 'EUR'], day('2023-01-01'), day('2024-03-01'));
    expect(rateOn(day('2023-06-01'), 'USD')).toBe(1.2);
    expect(rateOn(day('2024-01-31'), 'USD')).toBe(1.2);
    expect(rateOn(day('2024-02-01'), 'USD')).toBe(1.3);
    expect(rateOn(day('2024-02-20'), 'USD')).toBe(1.3);
    expect(unavailable).toEqual(['EUR']);
    expect(provenance?.source).toBe('kept');
    nothingAsked();
  });

  it('gives today the newest entered rate at once, and is only as good as the worst one in use', async () => {
    await getExchangeRatesWithProvenance();
    saveEnteredRates([usd('2024-02-01', '1.3')]);
    const { rates, provenance } = await getExchangeRatesWithProvenance();
    expect(rates.USD).toBe(1.3);
    expect(provenanceFor(provenance, ['GBP', 'USD']).source).toBe('kept');
    expect(provenanceFor(provenance, ['USD']).asOf).toEqual(day('2024-02-01'));
    expect(provenanceFor(provenance, ['USD', 'EUR']).source).toBe('fallback');
  });

  it('still uses what was fetched while it was on', async () => {
    linked = true;
    await getHistoricalRates(['USD'], day('2024-01-01'), day('2024-01-10'));
    linked = false;
    asked.history.mockClear();
    saveEnteredRates([usd('2024-02-01', '1.3')]);
    const { rateOn } = await getHistoricalRates(['USD'], day('2024-01-01'), day('2024-03-01'));
    expect(rateOn(day('2024-01-06'), 'USD')).toBe(1.4);
    expect(rateOn(day('2024-02-02'), 'USD')).toBe(1.3);
    nothingAsked();
  });
});

describe('with the link on', () => {
  it('uses the published rate, and an entered one only where nobody publishes', async () => {
    linked = true;
    saveEnteredRates([usd('2024-01-05', '9'), { currency: 'AED', day: '2024-01-01', perPound: '4.6' }]);
    const { rateOn, unavailable } = await getHistoricalRates(['AED', 'USD'], day('2024-01-01'), day('2024-01-10'));
    expect(rateOn(day('2024-01-06'), 'USD')).toBe(1.4);
    expect(rateOn(day('2024-01-06'), 'AED')).toBe(4.6);
    expect(unavailable).toEqual([]);
    const { rates, provenance } = await getExchangeRatesWithProvenance();
    expect(rates).toMatchObject({ USD: 1.4, AED: 5 });
    expect(provenance.source).toBe('ecb');
  });

  it('falls back on what is kept when neither service answers', async () => {
    linked = true;
    asked.latest.mockRejectedValueOnce(new Error('offline'));
    asked.latestReference.mockResolvedValueOnce(null);
    saveEnteredRates([usd('2024-01-05', '1.3')]);
    const { rates, provenance } = await getExchangeRatesWithProvenance();
    expect(rates.USD).toBe(1.3);
    expect(provenance.source).toBe('kept');
    expect(provenance.linkOff).toBeUndefined();
  });
});

describe('a payment with no rate', () => {
  const accounts = [{ id: 'pounds', currency: 'GBP' }, { id: 'dollars', currency: 'USD' }, { id: 'dirhams', currency: 'AED' }];
  const at = datedFactors(() => ({
    factors: new Map([['dollars', toDecimal('0.8')], ['dirhams', toDecimal('0.2')]]),
    unconverted: [],
    atTodaysRate: new Set(['dirhams'])
  }));
  const row = (accountId: string) => ({ accountId, date: day('2024-01-01') });

  it('counts as nothing in a total, never as pounds and never at another day’s rate', () => {
    const totals = countOnlyWhatConverts(at, accounts, 'GBP');
    expect(at(row('dirhams'))).toBeNull();
    expect(totals?.(row('dirhams'))?.toNumber()).toBe(0);
    expect(totals?.(row('dollars'))?.toNumber()).toBe(0.8);
    expect(totals?.(row('pounds'))).toBeNull();
    expect(countOnlyWhatConverts(undefined, accounts, 'GBP')?.(row('dollars'))?.toNumber()).toBe(0);
  });

  it('leaves a ledger in one currency exactly as it was', () => {
    expect(countOnlyWhatConverts(undefined, [accounts[0]], 'GBP')).toBeUndefined();
  });
});
