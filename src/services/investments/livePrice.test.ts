import { describe, expect, it } from 'vitest';
import { hasLivePrice, outOfDateDays, priceAgeInDays } from './livePrice';

const NOW = new Date(2026, 11, 26, 9, 0);
const daysAgo = (days: number): Date => new Date(2026, 11, 26 - days, 22, 30);

describe('hasLivePrice', () => {
  it.each(['AAPL', 'BRK-B', 'SHEL.L', 'BTC-USD', '0P0000KSPA.L', 'shel.l'])('asks about %s', (symbol) => {
    expect(hasLivePrice(symbol)).toBe(true);
  });

  it.each(['EXAMPLE 9.5% NOTE 32', 'SAMPLE A/B AUTOCALL', 'AVERYLONGPRODUCTNAMEWITHNOSPACES', ''])(
    'never asks about %j',
    (symbol) => {
      expect(hasLivePrice(symbol)).toBe(false);
    }
  );
});

describe('outOfDateDays', () => {
  const live = { symbol: 'SHEL.L', hasPrice: true };

  it('counts calendar days, whatever the hour', () => {
    expect(priceAgeInDays(daysAgo(1), NOW)).toBe(1);
    expect(priceAgeInDays(daysAgo(0), NOW)).toBe(0);
  });

  it('counts whole days across a clock change', () => {
    expect(priceAgeInDays(new Date(2026, 9, 20), new Date(2026, 9, 30))).toBe(10);
  });

  it('allows a week and warns on the eighth day', () => {
    expect(outOfDateDays({ ...live, lastUpdated: daysAgo(7) }, NOW)).toBeNull();
    expect(outOfDateDays({ ...live, lastUpdated: daysAgo(8) }, NOW)).toBe(8);
  });

  it('says nothing about a price the person sets, or one that is missing', () => {
    expect(outOfDateDays({ symbol: 'EXAMPLE 9.5% NOTE 32', hasPrice: true, lastUpdated: daysAgo(200) }, NOW)).toBeNull();
    expect(outOfDateDays({ ...live, hasPrice: false, lastUpdated: daysAgo(200) }, NOW)).toBeNull();
    expect(outOfDateDays({ ...live, lastUpdated: null }, NOW)).toBeNull();
  });
});
