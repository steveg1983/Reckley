import { describe, it, expect } from 'vitest';
import { toDecimal } from '../../utils/decimal';
import { priceAfterSplit, priceAfterSplitRemoved, readSplitRatio, splitOutcome } from './shareSplit';
import { refoldPosition } from './refoldPosition';
import { buildSecurityRegister } from './securityRegister';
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

describe('splitOutcome', () => {
  const oneForThree = { to: toDecimal('1'), from: toDecimal('3') };
  const buy = (date: string, quantity: string) => ({ date, kind: 'buy' as const, quantity, amount: '100' });

  it('finds the part share left over', () => {
    const out = splitOutcome([buy('2026-01-01', '100')], toDecimal('0'), '2026-03-01', oneForThree);
    expect(out?.after.toString()).toBe('33.33333333');
    expect(out?.partShare.toString()).toBe('0.33333333');
  });

  it('leaves none over when the ratio divides exactly, although a third does not', () => {
    const out = splitOutcome([buy('2026-01-01', '99')], toDecimal('0'), '2026-03-01', oneForThree);
    expect(out?.after.toString()).toBe('33');
    expect(out?.partShare.isZero()).toBe(true);
  });

  it('asks nothing of a holding already in fractions, which stays in them', () => {
    const out = splitOutcome([buy('2026-01-01', '10.25')], toDecimal('0'), '2026-03-01', twoForOne);
    expect(out?.after.toString()).toBe('20.5');
    expect(out?.partShare.isZero()).toBe(true);
  });

  it('counts what was held on the day, not what was bought since', () => {
    const events = [buy('2026-01-01', '30'), buy('2026-04-01', '1')];
    expect(splitOutcome(events, toDecimal('31'), '2026-03-01', oneForThree)?.before.toString()).toBe('30');
    expect(splitOutcome(events, toDecimal('31'), '2025-12-01', oneForThree)).toBeNull();
  });

  it('uses what is held when no trades are recorded', () => {
    expect(splitOutcome([], toDecimal('10'), '2026-03-01', oneForThree)?.after.toString()).toBe('3.33333333');
  });

  it('once the part share is sold, whole shares are what is left, in every fold', () => {
    const base = {
      accountId: 'a', symbol: 'ABC.L', securityName: 'Sample', price: null, fees: null,
      currency: 'GBP', source: 'manual' as const, splitFrom: null
    };
    const events = [
      { ...base, id: '1', date: '2026-01-01', kind: 'buy' as const, quantity: '100', amount: '300' },
      { ...base, id: '2', date: '2026-03-01', kind: 'split' as const, quantity: '1', amount: '0', splitFrom: '3' },
      { ...base, id: '3', date: '2026-03-01', kind: 'sell' as const, quantity: '0.33333333', price: '10', amount: '3.33' }
    ];
    expect(refoldPosition(events)?.quantity.toString()).toBe('33');
    const register = buildSecurityRegister(events, []);
    expect(register.endQuantity.toString()).toBe('33');
    // The piece cost 1/100 of the 300 paid.
    expect(register.realisedGain.toDecimalPlaces(2).toString()).toBe('0.33');
  });
});
