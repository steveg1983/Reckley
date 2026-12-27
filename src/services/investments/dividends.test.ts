import { describe, it, expect } from 'vitest';
import { toDecimal } from '../../utils/decimal';
import {
  cashDividendDescription,
  holdingDividends,
  leftoverDividendDescription,
  taxedDividendLines,
  reinvestedDividendDescription,
  type TransactionForDividends
} from './dividends';
import { tradeDateCompanions, tradeRowDescriptions } from './tradeDateCompanions';

// Every figure invented: this repo is public.

const row = (over: Partial<TransactionForDividends> = {}): TransactionForDividends => ({
  id: 'row',
  accountId: 'portfolio',
  date: '2026-03-01',
  description: cashDividendDescription('ABC.L'),
  amount: 12.5,
  ...over
});

describe('holdingDividends', () => {
  it('a holding that has had none says so, and remembers no choice', () => {
    const out = holdingDividends('ABC.L', ['portfolio'], [], []);
    expect(out.count).toBe(0);
    expect(out.total.toString()).toBe('0');
    expect(out.lastChoice).toBeNull();
  });

  it('totals cash and reinvested together, and says how much was reinvested', () => {
    const out = holdingDividends('ABC.L', ['portfolio', 'cash'], [
      row({ accountId: 'cash', amount: 10 }),
      row({ date: '2026-06-01', description: reinvestedDividendDescription(toDecimal('1.5'), 'ABC.L'), amount: 15 })
    ], []);
    expect(out.count).toBe(2);
    expect(out.total.toString()).toBe('25');
    expect(out.reinvested.toString()).toBe('15');
  });

  it('remembers how the MOST RECENT one was taken, whatever order the rows come in', () => {
    const cashLast = holdingDividends('ABC.L', ['portfolio'], [
      row({ date: '2026-09-01' }),
      row({ date: '2026-06-01', description: reinvestedDividendDescription(toDecimal('2'), 'ABC.L') })
    ], []);
    expect(cashLast.lastChoice).toBe('cash');
    const sharesLast = holdingDividends('ABC.L', ['portfolio'], [
      row({ date: new Date('2026-09-01T00:00:00.000Z'), description: reinvestedDividendDescription(toDecimal('2'), 'ABC.L') }),
      row({ date: '2026-06-01' })
    ], []);
    expect(sharesLast.lastChoice).toBe('shares');
  });

  it('never counts another security, another portfolio, or a row somebody reworded', () => {
    const out = holdingDividends('ABC.L', ['portfolio'], [
      row({ description: cashDividendDescription('ABC.LX') }),
      row({ description: reinvestedDividendDescription(toDecimal('2'), 'XABC.L') }),
      row({ accountId: 'elsewhere' }),
      row({ description: 'Dividend from ABC.L' })
    ], []);
    expect(out.count).toBe(0);
  });
});

describe('tax taken off, and cash left over', () => {
  it('writes the dividend before tax and the tax against it, coming to what arrived', () => {
    const lines = taxedDividendLines({
      net: toDecimal('85.10'), tax: toDecimal('14.90'), dividendCategoryId: 'div', taxCategoryId: 'tax'
    });
    expect(lines.map((line) => [line.category, line.amount])).toEqual([['div', 100], ['tax', -14.9]]);
  });

  it('counts a taxed dividend before its tax, and says the tax', () => {
    const out = holdingDividends('ABC.L', ['portfolio'], [row({ id: 'a', amount: 85 }), row({ id: 'b', amount: 10 })], [
      { transactionId: 'a', amount: 100 },
      { transactionId: 'a', amount: -15 },
      { transactionId: 'elsewhere', amount: -7 }
    ]);
    expect(out.total.toString()).toBe('110');
    expect(out.tax.toString()).toBe('15');
    expect(out.count).toBe(2);
  });

  it('adds cash left over to the total without calling it another payment or another choice', () => {
    const three = toDecimal('3');
    const out = holdingDividends('ABC.L', ['portfolio', 'cash'], [
      row({ id: 'a', description: reinvestedDividendDescription(three, 'ABC.L'), amount: 30 }),
      row({ id: 'b', accountId: 'cash', date: '2026-03-02', description: leftoverDividendDescription(three, 'ABC.L'), amount: 2 })
    ], []);
    expect(out.total.toString()).toBe('32');
    expect(out.reinvested.toString()).toBe('30');
    expect(out.count).toBe(1);
    expect(out.lastChoice).toBe('shares');
  });
});

describe('a reinvested dividend and its register row', () => {
  it('the event finds the income row the writer wrote, on its own day', () => {
    const quantity = toDecimal('1.23456');
    const event = { date: '2026-03-01', kind: 'reinvest' as const, quantity: quantity.toString(), symbol: 'ABC.L' };
    expect(tradeRowDescriptions(event)).toEqual([
      reinvestedDividendDescription(quantity, 'ABC.L'),
      leftoverDividendDescription(quantity, 'ABC.L')
    ]);
    const found = tradeDateCompanions(event, [
      { id: 'income', accountId: 'portfolio', date: '2026-03-01', description: reinvestedDividendDescription(quantity, 'ABC.L') },
      { id: 'other-day', accountId: 'portfolio', date: '2026-03-02', description: reinvestedDividendDescription(quantity, 'ABC.L') },
      { id: 'cash', accountId: 'portfolio', date: '2026-03-01', description: cashDividendDescription('ABC.L') }
    ], []);
    expect(found).toEqual(['income']);
  });

  it('a split moves no money, so it has no register row to find', () => {
    expect(tradeRowDescriptions({ date: '2026-03-01', kind: 'split', quantity: '2', symbol: 'ABC.L' })).toEqual([]);
  });
});
