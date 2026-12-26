import { describe, expect, it } from 'vitest';
import { buildHoldingsAsAt } from './holdingsAsAt';
import { buildInvestmentValuation, type SymbolPricePoint } from './investmentValuation';
import { priceInMoney, ratesNeeded, type DayRates } from './priceConversion';
import type { InvestmentEvent } from './events';
import { toDecimal } from '../../utils/decimal';

/** Every symbol and figure invented: this repo is public. */

/** A dollar is worth 80p until March and 75p from then on. */
const rates: DayRates = (from, to, day) =>
  from === 'USD' && to === 'GBP' ? toDecimal(day < '2024-03-01' ? '0.80' : '0.75') : null;

/** Ten shares in a sterling account, £800 paid (at $100 and 80p). */
const bought: InvestmentEvent = {
  id: 'e-1',
  accountId: 'isa',
  symbol: 'ACME',
  securityName: 'Acme Inc',
  date: '2024-01-10',
  kind: 'buy',
  quantity: '10',
  price: '80',
  fees: null,
  amount: '800',
  currency: 'GBP',
  splitFrom: null,
};

const dollars = (date: string, price: string): SymbolPricePoint => ({
  symbol: 'ACME', date, price, currency: 'USD',
});

const prices = [dollars('2024-01-10', '100'), dollars('2024-02-01', '120'), dollars('2024-04-01', '120')];

describe('a share priced in another currency than its account', () => {
  it('is valued in the account money, each price at its own day’s rate', () => {
    const v = buildInvestmentValuation([bought], [], prices, rates);

    expect(v.deltaAt('isa', '2024-01-10').toString()).toBe('0');
    expect(v.deltaAt('isa', '2024-02-01').toString()).toBe('160'); // 10 × $120 × 0.80 − £800
    // The same dollar price, a weaker dollar: the past keeps its own rate.
    expect(v.deltaAt('isa', '2024-04-01').toString()).toBe('100'); // 10 × $120 × 0.75 − £800
    expect(v.deltaAt('isa', '2024-02-01').toString()).toBe('160');
    expect(v.currencyMismatches).toBe(0);
    expect(v.convertedPositions).toBe(1);
  });

  it('stays at cost, and is counted, when there are no rates', () => {
    const v = buildInvestmentValuation([bought], [], prices, null);

    expect(v.deltaAt('isa', '2024-04-01').toString()).toBe('0');
    expect(v.currencyMismatches).toBe(1);
    expect(v.convertedPositions).toBe(0);
  });

  it('stays at cost when one of its prices has no rate', () => {
    const v = buildInvestmentValuation(
      [bought], [], [...prices, { ...dollars('2024-05-01', '9000'), currency: 'XYZ' }], rates
    );

    expect(v.deltaAt('isa', '2024-04-01').toString()).toBe('0');
    expect(v.currencyMismatches).toBe(1);
  });

  it('reads the same in the holdings report as in the valuation', () => {
    const v = buildInvestmentValuation([bought], [], prices, rates);
    for (const day of ['2024-01-10', '2024-02-15', '2024-04-01']) {
      const [position] = buildHoldingsAsAt([bought], [], prices, day, rates).positions;
      expect(position?.gain?.toString()).toBe(v.deltaAt('isa', day).toString());
    }
    const without = buildHoldingsAsAt([bought], [], prices, '2024-04-01');
    expect(without.positions[0]?.value).toBeNull();
    expect(without.currencyMismatches).toBe(1);
  });
});

describe('priceInMoney', () => {
  it('asks for no rate when the price is already in the account money', () => {
    const never: DayRates = () => {
      throw new Error('asked for a rate');
    };
    expect(priceInMoney({ date: '2024-01-10', price: '12.5', currency: 'GBP' }, 'GBP', never)?.toString()).toBe('12.5');
  });
});

describe('ratesNeeded', () => {
  it('is nothing at all when every price is in its account’s money', () => {
    expect(ratesNeeded([bought], [{ ...prices[0], currency: 'GBP' }])).toBeNull();
  });

  it('names both currencies, from the first price that needs them', () => {
    expect(ratesNeeded([bought], prices)).toEqual({ currencies: ['GBP', 'USD'], from: '2024-01-10' });
  });

  it('leaves out the prices of a share nobody holds', () => {
    expect(ratesNeeded([bought], [{ ...dollars('2020-01-01', '5'), symbol: 'OTHER' }])).toBeNull();
  });
});
