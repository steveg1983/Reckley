import { describe, expect, it } from 'vitest';
import { toDecimal } from '../../utils/decimal';
import { inOwnCurrency, tradeMoney } from './foreignTrade';
import { refoldPosition } from './refoldPosition';

// Every figure invented; this repo is public.
const d = toDecimal;

describe('tradeMoney', () => {
  it('leaves a trade in the account’s own money alone', () => {
    const money = tradeMoney({ side: 'buy', quantity: d(10), price: d(3), costs: d(5), accountTotal: null });
    expect(money?.own.toString()).toBe('35');
    expect(money?.amount.toString()).toBe('35');
    expect(money?.price.toString()).toBe('3');
    expect(money?.fxRate).toBeNull();
  });

  it('takes the rate from the two totals, charges and all', () => {
    // $1,000 of shares and $10 of charges, for £808.
    const money = tradeMoney({ side: 'buy', quantity: d(10), price: d(100), costs: d(10), accountTotal: d(808) });
    expect(money?.own.toString()).toBe('1010');
    expect(money?.amount.toString()).toBe('808');
    expect(money?.fxRate).toBe('0.8');
    expect(money?.price.toString()).toBe('80');
    expect(money?.costs.toString()).toBe('8');
  });

  it('takes the charges off a sale before finding the rate', () => {
    const money = tradeMoney({ side: 'sell', quantity: d(10), price: d(100), costs: d(10), accountTotal: d(792) });
    expect(money?.own.toString()).toBe('990');
    expect(money?.fxRate).toBe('0.8');
  });

  it('refuses figures that make no rate', () => {
    const base = { side: 'buy' as const, quantity: d(10), costs: d(0) };
    expect(tradeMoney({ ...base, price: d(0), accountTotal: d(50) })).toBeNull();
    expect(tradeMoney({ ...base, price: d(5), accountTotal: d(0) })).toBeNull();
  });
});

describe('inOwnCurrency', () => {
  const buy = (quantity: string, amount: string, fxRate: string | null) =>
    ({ kind: 'buy' as const, quantity, amount, fxRate });

  it('turns each cost back at its own trade’s rate', () => {
    const own = inOwnCurrency([buy('10', '800', '0.8'), buy('10', '1500', '0.75')], d(3000));
    expect(own?.map((event) => event.amount)).toEqual(['1000', '2000']);
  });

  it('works out the one buy recorded before rates were kept', () => {
    // $1,000 (no rate) and $2,000: the pool says $3,000, so the first is $1,000.
    const own = inOwnCurrency([buy('10', '800', null), buy('10', '1500', '0.75')], d(3000));
    expect(own?.map((event) => Number(event.amount))).toEqual([1000, 2000]);
  });

  it('still works it out after some were sold', () => {
    // 20 units for $3,000, half sold at the average: $1,500 of cost is left.
    const events = [
      buy('10', '800', null),
      buy('10', '1500', '0.75'),
      { kind: 'sell' as const, quantity: '10', amount: '1300', fxRate: '0.7' }
    ];
    const own = inOwnCurrency(events, d(1500));
    expect(Number(own?.[0].amount)).toBe(1000);
    const position = refoldPosition(own ?? []);
    expect(position?.quantity.toString()).toBe('10');
    expect(position?.averageCost.toNumber()).toBe(150);
  });

  it('answers null for two of them, rather than guessing', () => {
    expect(inOwnCurrency([buy('10', '800', null), buy('10', '1500', null)], d(3000))).toBeNull();
  });
});
