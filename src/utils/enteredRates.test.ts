import { describe, expect, it } from 'vitest';
import { enteredByCurrency, parseEnteredRates, readRate, withoutRate, withRate } from './enteredRates';

const usd = (day: string, perPound: string) => ({ currency: 'USD', day, perPound });

describe('rates entered by hand', () => {
  it('reads a figure as typed, and refuses what is not a rate', () => {
    expect(readRate(' 1.25 ')).toBe('1.25');
    expect(readRate('1,250.5')).toBe('1250.5');
    for (const wrong of ['', '0', '0.00', '-1', 'abc', '1.2.3', '1e5']) expect(readRate(wrong)).toBeNull();
  });

  it('keeps one rate for a currency and a day, newest day first', () => {
    const list = withRate(withRate(withRate([], usd('2026-01-01', '1.2')), usd('2026-03-01', '1.3')), usd('2026-01-01', '1.25'));
    expect(list).toEqual([usd('2026-03-01', '1.3'), usd('2026-01-01', '1.25')]);
    expect(withoutRate(list, 'USD', '2026-03-01')).toEqual([usd('2026-01-01', '1.25')]);
  });

  it('leaves out what it cannot read, and never a rate for the pound itself', () => {
    const stored = JSON.stringify([
      usd('2026-01-01', '1.25'),
      { currency: 'GBP', day: '2026-01-01', perPound: '2' },
      { currency: 'usd', day: '2026-01-01', perPound: '2' },
      { currency: 'EUR', day: 'January', perPound: '1.1' },
      { currency: 'EUR', day: '2026-01-01', perPound: 1.1 },
      null
    ]);
    expect(parseEnteredRates(stored)).toEqual([usd('2026-01-01', '1.25')]);
    expect(parseEnteredRates('{')).toEqual([]);
    expect(parseEnteredRates(null)).toEqual([]);
    expect(enteredByCurrency([usd('2026-01-01', '1.25')]).get('USD')).toEqual({ '2026-01-01': 1.25 });
  });
});
