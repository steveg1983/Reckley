import { describe, it, expect } from 'vitest';
import { toDecimal } from '../../utils/decimal';
import {
  cashDividendDescription,
  holdingDividends,
  reinvestedDividendDescription,
  type TransactionForDividends
} from './dividends';
import { tradeDateCompanions, tradeRowDescriptions } from './tradeDateCompanions';

// Every figure invented: this repo is public.

const row = (over: Partial<TransactionForDividends> = {}): TransactionForDividends => ({
  accountId: 'portfolio',
  date: '2026-03-01',
  description: cashDividendDescription('ABC.L'),
  amount: 12.5,
  ...over
});

describe('holdingDividends', () => {
  it('a holding that has had none says so, and remembers no choice', () => {
    const out = holdingDividends('ABC.L', ['portfolio'], []);
    expect(out.count).toBe(0);
    expect(out.total.toString()).toBe('0');
    expect(out.lastChoice).toBeNull();
  });

  it('totals cash and reinvested together, and says how much was reinvested', () => {
    const out = holdingDividends('ABC.L', ['portfolio', 'cash'], [
      row({ accountId: 'cash', amount: 10 }),
      row({ date: '2026-06-01', description: reinvestedDividendDescription(toDecimal('1.5'), 'ABC.L'), amount: 15 })
    ]);
    expect(out.count).toBe(2);
    expect(out.total.toString()).toBe('25');
    expect(out.reinvested.toString()).toBe('15');
  });

  it('remembers how the MOST RECENT one was taken, whatever order the rows come in', () => {
    const cashLast = holdingDividends('ABC.L', ['portfolio'], [
      row({ date: '2026-09-01' }),
      row({ date: '2026-06-01', description: reinvestedDividendDescription(toDecimal('2'), 'ABC.L') })
    ]);
    expect(cashLast.lastChoice).toBe('cash');
    const sharesLast = holdingDividends('ABC.L', ['portfolio'], [
      row({ date: new Date('2026-09-01T00:00:00.000Z'), description: reinvestedDividendDescription(toDecimal('2'), 'ABC.L') }),
      row({ date: '2026-06-01' })
    ]);
    expect(sharesLast.lastChoice).toBe('shares');
  });

  it('never counts another security, another portfolio, or a row somebody reworded', () => {
    const out = holdingDividends('ABC.L', ['portfolio'], [
      row({ description: cashDividendDescription('ABC.LX') }),
      row({ description: reinvestedDividendDescription(toDecimal('2'), 'XABC.L') }),
      row({ accountId: 'elsewhere' }),
      row({ description: 'Dividend from ABC.L' })
    ]);
    expect(out.count).toBe(0);
  });
});

describe('a reinvested dividend and its register row', () => {
  it('the event finds the income row the writer wrote, on its own day', () => {
    const quantity = toDecimal('1.23456');
    const event = { date: '2026-03-01', kind: 'reinvest' as const, quantity: quantity.toString(), symbol: 'ABC.L' };
    expect(tradeRowDescriptions(event)).toEqual([reinvestedDividendDescription(quantity, 'ABC.L')]);
    const found = tradeDateCompanions(event, [
      { id: 'income', accountId: 'portfolio', date: '2026-03-01', description: reinvestedDividendDescription(quantity, 'ABC.L') },
      { id: 'other-day', accountId: 'portfolio', date: '2026-03-02', description: reinvestedDividendDescription(quantity, 'ABC.L') },
      { id: 'cash', accountId: 'portfolio', date: '2026-03-01', description: cashDividendDescription('ABC.L') }
    ]);
    expect(found).toEqual(['income']);
  });

  it('a split moves no money, so it has no register row to find', () => {
    expect(tradeRowDescriptions({ date: '2026-03-01', kind: 'split', quantity: '2', symbol: 'ABC.L' })).toEqual([]);
  });
});
