import { describe, it, expect } from 'vitest';
import { toDecimal } from '../../utils/decimal';
import { priceAfterSplit, priceAfterSplitRemoved, readSplitRatio } from './shareSplit';
import { readEventKind, splitFactor, toInvestmentEvent } from './events';

// Every figure invented: this repo is public.

const twoForOne = { to: toDecimal('2'), from: toDecimal('1') };

describe('readSplitRatio', () => {
  it('reads two plain numbers above zero', () => {
    const read = readSplitRatio(' 3 ', '2');
    expect(read.error).toBeNull();
    expect(read.ratio?.to.toString()).toBe('3');
    expect(read.ratio?.from.toString()).toBe('2');
  });

  it('refuses a blank, a zero, a negative and a word', () => {
    for (const [to, from] of [['', '1'], ['2', '0'], ['-2', '1'], ['two', '1']]) {
      expect(readSplitRatio(to, from).ratio).toBeNull();
    }
  });

  it('refuses the same number on both sides, which is no split', () => {
    const read = readSplitRatio('1', '1.0');
    expect(read.ratio).toBeNull();
    expect(read.error).toMatch(/changes nothing/);
  });
});

describe('priceAfterSplit', () => {
  it('scales the last price known on or before the day', () => {
    expect(
      priceAfterSplit([{ date: '2026-01-05', price: '10' }, { date: '2026-02-01', price: '12' }], '2026-03-01', twoForOne)
    ).toBe('6');
  });

  it('a price on the day of the split is the one scaled', () => {
    expect(priceAfterSplit([{ date: '2026-03-01', price: '12.5' }], '2026-03-01', twoForOne)).toBe('6.25');
  });

  it('writes nothing when a later price exists: that one is already per new unit', () => {
    expect(
      priceAfterSplit([{ date: '2026-02-01', price: '12' }, { date: '2026-03-02', price: '6.1' }], '2026-03-01', twoForOne)
    ).toBeNull();
  });

  it('writes nothing when there is no price to scale', () => {
    expect(priceAfterSplit([], '2026-03-01', twoForOne)).toBeNull();
  });

  it('a consolidation scales the price up, kept to eight places', () => {
    expect(
      priceAfterSplit([{ date: '2026-02-01', price: '0.37' }], '2026-03-01', { to: toDecimal('1'), from: toDecimal('3') })
    ).toBe('1.11');
    expect(
      priceAfterSplit([{ date: '2026-02-01', price: '1' }], '2026-03-01', { to: toDecimal('3'), from: toDecimal('1') })
    ).toBe('0.33333333');
  });
});

describe('priceAfterSplitRemoved', () => {
  it('puts back exactly what priceAfterSplit took off', () => {
    const adjusted = priceAfterSplit([{ date: '2026-02-01', price: '12.5' }], '2026-03-01', twoForOne);
    expect(adjusted).toBe('6.25');
    expect(
      priceAfterSplitRemoved(
        [{ date: '2026-02-01', price: '12.5' }, { date: '2026-03-01', price: '6.25' }],
        '2026-03-01',
        twoForOne
      )
    ).toBe('12.5');
  });

  it('says so when a later price exists, and writes nothing', () => {
    expect(
      priceAfterSplitRemoved(
        [{ date: '2026-03-01', price: '6.25' }, { date: '2026-03-02', price: '6.3' }],
        '2026-03-01',
        twoForOne
      )
    ).toBe('later');
  });

  it('has nothing to put back when the day of the split has no price', () => {
    expect(priceAfterSplitRemoved([{ date: '2026-02-01', price: '12.5' }], '2026-03-01', twoForOne)).toBeNull();
  });
});

describe('the event kinds', () => {
  it('a split multiplies by new over old, and nothing else is a split', () => {
    expect(splitFactor({ kind: 'split', quantity: '3', splitFrom: '2' })?.toString()).toBe('1.5');
    expect(splitFactor({ kind: 'buy', quantity: '3', splitFrom: '2' })).toBeNull();
    expect(splitFactor({ kind: 'split', quantity: '3', splitFrom: null })).toBeNull();
    expect(splitFactor({ kind: 'split', quantity: '3', splitFrom: '0' })).toBeNull();
  });

  it('reads the five kinds and refuses any other word', () => {
    for (const kind of ['buy', 'reinvest', 'sell', 'write_off', 'split']) {
      expect(readEventKind(kind)).toBe(kind);
    }
    expect(readEventKind('dividend')).toBeNull();
    expect(readEventKind(null)).toBeNull();
  });

  it('a stored split comes back with its old side, and a row without the column has none', () => {
    const base = {
      id: 'e-1',
      account_id: 'acct-1',
      symbol: 'ABC.L',
      security_name: 'Alphabet Soup Holdings',
      event_date: '2026-03-01',
      quantity: 2,
      price: null,
      fees: null,
      amount: 0,
      currency: 'GBP',
      source: 'manual'
    };
    expect(toInvestmentEvent({ ...base, kind: 'split', split_from: 1 })?.splitFrom).toBe('1');
    expect(toInvestmentEvent({ ...base, kind: 'buy' })?.splitFrom).toBeNull();
    expect(toInvestmentEvent({ ...base, kind: 'dividend' })).toBeNull();
  });
});
