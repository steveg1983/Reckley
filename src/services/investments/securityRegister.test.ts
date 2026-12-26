import { describe, it, expect } from 'vitest';
import { buildSecurityRegister } from './securityRegister';
import type { InvestmentEvent } from './events';
import type { HoldingPricePoint } from './holdingRegister';

// Every figure invented. The SHAPES are the measured Money register: buys and
// sells carrying their own prices, dividends absent (they are cash), prices
// arriving between trades, sold-out stretches with quotes still ticking, and
// one worthless delisting.

const event = (over: Partial<InvestmentEvent> = {}): InvestmentEvent => ({
  id: 'e-1',
  accountId: 'acct-1',
  symbol: 'ABC.L',
  securityName: 'Alphabet Soup Holdings',
  date: '2013-01-10',
  kind: 'buy',
  quantity: '100',
  price: '10',
  fees: null,
  amount: '1000',
  currency: 'GBP',
  source: 'import',
  splitFrom: null,
  ...over
});

const point = (date: string, price: string, source: HoldingPricePoint['source'] = 'quote'): HoldingPricePoint =>
  ({ date, price, source });

describe('buildSecurityRegister', () => {
  it('folds buy, revaluation, sell and closure — realised gain on the pooled basis', () => {
    const out = buildSecurityRegister(
      [
        event(),
        event({ id: 'e-2', date: '2013-06-01', kind: 'sell', quantity: '40', price: '12', amount: '480' }),
        event({ id: 'e-3', date: '2013-09-01', kind: 'sell', quantity: '60', price: '11', amount: '660' })
      ],
      [point('2013-03-01', '12')]
    );

    expect(
      out.lines.map((l) => ({
        kind: l.kind,
        qty: l.quantityAfter.toString(),
        amount: l.amount.toString(),
        realised: l.realised?.toString() ?? null,
        running: l.runningValue.toString()
      }))
    ).toEqual([
      { kind: 'buy', qty: '100', amount: '1000', realised: null, running: '1000' },
      { kind: 'revaluation', qty: '100', amount: '200', realised: null, running: '1200' },
      // 40 units leave at the pool's £10 average: realised 480 − 400 = 80.
      { kind: 'sell', qty: '60', amount: '-480', realised: '80', running: '720' },
      { kind: 'sell', qty: '0', amount: '-660', realised: '60', running: '0' }
    ]);
    expect(out.endQuantity.isZero()).toBe(true);
    expect(out.invested.toString()).toBe('1000');
    expect(out.proceeds.toString()).toBe('1140');
    // For a fully-closed position, realised = proceeds − invested. Always.
    expect(out.realisedGain.toString()).toBe('140');
  });

  it('lands a buy at cost and lets the next price absorb the fees', () => {
    const out = buildSecurityRegister(
      [event({ amount: '1012.5', fees: '12.5' })],
      [point('2013-02-01', '10')]
    );

    expect(out.lines.map((l) => l.runningValue.toString())).toEqual(['1012.5', '1000']);
    expect(out.lines[1].amount.toString()).toBe('-12.5');
  });

  it('counts prices from before the first trade, and never draws them', () => {
    const out = buildSecurityRegister([event()], [point('2010-01-01', '3', 'import')]);

    expect(out.lines).toHaveLength(1);
    expect(out.skipped.pricesBeforeFirstTrade).toBe(1);
  });

  it('counts prices from a sold-out stretch — nothing held is nothing to revalue', () => {
    // The measured shape: sold out in January, back in by July, quotes
    // ticking in between.
    const out = buildSecurityRegister(
      [
        event(),
        event({ id: 'e-2', date: '2013-02-01', kind: 'sell', quantity: '100', price: '11', amount: '1100' }),
        event({ id: 'e-3', date: '2013-07-01', kind: 'buy', quantity: '50', price: '9', amount: '450' })
      ],
      [point('2013-04-01', '12'), point('2013-08-01', '10')]
    );

    expect(out.skipped.pricesWhileNothingHeld).toBe(1);
    const last = out.lines[out.lines.length - 1];
    expect(last.kind).toBe('revaluation');
    expect(last.runningValue.toString()).toBe('500'); // 50 × 10
  });

  it('realises a write-off as the pooled cost lost, receiving nothing', () => {
    const out = buildSecurityRegister(
      [event(), event({ id: 'e-2', date: '2016-10-26', kind: 'write_off', price: null, amount: '0' })],
      []
    );

    const writeOff = out.lines[1];
    expect(writeOff.amount.isZero()).toBe(true);
    expect(writeOff.realised?.toString()).toBe('-1000');
    expect(out.endQuantity.isZero()).toBe(true);
    expect(out.endValue.isZero()).toBe(true);
    expect(out.realisedGain.toString()).toBe('-1000');
  });

  it('clamps a sell of more than is held, and counts it as broken data', () => {
    const out = buildSecurityRegister(
      [event(), event({ id: 'e-2', date: '2013-02-01', kind: 'sell', quantity: '150', price: '10', amount: '1500' })],
      []
    );

    expect(out.skipped.soldMoreThanHeld).toBe(1);
    expect(out.endQuantity.isZero()).toBe(true);
    // The clamp is about the POOL, not the money: the proceeds are what they
    // were, so realised carries the full receipt against the whole pool.
    expect(out.realisedGain.toString()).toBe('500');
  });

  it('derives a trades-only register when there is no price series', () => {
    // A symbol-less security: 11 of the owner's have no ticker, so no prices
    // — the register is its trades, honestly.
    const out = buildSecurityRegister(
      [event(), event({ id: 'e-2', date: '2013-06-01', kind: 'sell', quantity: '100', price: '13', amount: '1300' })],
      []
    );

    expect(out.lines.map((l) => l.kind)).toEqual(['buy', 'sell']);
    expect(out.realisedGain.toString()).toBe('300');
  });

  it('lets a same-day quote re-anchor AFTER the trade, not before it', () => {
    const out = buildSecurityRegister(
      [event()],
      [point('2013-01-10', '11')]
    );

    // Buy at cost first; the day's quote then revalues 100 × 11.
    expect(out.lines.map((l) => ({ kind: l.kind, running: l.runningValue.toString() }))).toEqual([
      { kind: 'buy', running: '1000' },
      { kind: 'revaluation', running: '1100' }
    ]);
  });
});

describe('a price that is the trade itself', () => {
  it('is folded into the trade’s line, and the value still follows it', () => {
    const out = buildSecurityRegister(
      [event()],
      [
        { date: '2013-01-10', price: '9.9', source: 'trade' },
        { date: '2013-02-01', price: '11', source: 'quote' }
      ]
    );

    expect(out.lines.map((l) => ({ kind: l.kind, amount: l.amount.toString(), running: l.runningValue.toString() }))).toEqual([
      { kind: 'buy', amount: '1000', running: '990' },
      { kind: 'revaluation', amount: '110', running: '1100' }
    ]);
    expect(out.endValue.toString()).toBe('1100');
  });

  it('is still drawn when it revalues units that were already held', () => {
    const out = buildSecurityRegister(
      [event(), event({ id: 'e-2', date: '2013-06-01', quantity: '10', price: '12', amount: '120' })],
      [
        { date: '2013-01-10', price: '10', source: 'trade' },
        { date: '2013-06-01', price: '12', source: 'trade' }
      ]
    );

    // The buy adds what it cost; the 100 already held then gain 2 each.
    expect(out.lines.map((l) => ({ kind: l.kind, running: l.runningValue.toString() }))).toEqual([
      { kind: 'buy', running: '1000' },
      { kind: 'buy', running: '1120' },
      { kind: 'revaluation', running: '1320' }
    ]);
  });

  it('is still drawn on a day with no trade of its own', () => {
    // Another account's buy: news to this one.
    const out = buildSecurityRegister([event()], [{ date: '2013-02-01', price: '11', source: 'trade' }]);
    expect(out.lines.map((l) => l.kind)).toEqual(['buy', 'revaluation']);
  });
});

describe('the currency guard — account money only', () => {
  it('refuses to draw a price in another currency, and counts it', () => {
    // The owner's first live FX holding: GBP events, a USD price series —
    // the pre-guard register drew 100 × $315 into £ figures.
    const out = buildSecurityRegister(
      [event()],
      [{ date: '2013-02-01', price: '315', source: 'trade', currency: 'USD' }]
    );

    expect(out.lines).toHaveLength(1); // the buy alone, at cost
    expect(out.skipped.pricesInOtherCurrency).toBe(1);
    expect(out.endValue.toString()).toBe('1000');
  });

  it('draws a price that declares the SAME currency, and one with none (legacy)', () => {
    const out = buildSecurityRegister(
      [event()],
      [
        { date: '2013-02-01', price: '11', source: 'quote', currency: 'GBP' },
        { date: '2013-03-01', price: '12', source: 'quote' }
      ]
    );

    expect(out.lines.map((l) => l.kind)).toEqual(['buy', 'revaluation', 'revaluation']);
    expect(out.skipped.pricesInOtherCurrency).toBe(0);
  });

  it('a dividend taken as shares joins the pool at its cost, and is not money paid in', () => {
    const out = buildSecurityRegister(
      [
        event(),
        event({ id: 'e-2', date: '2013-06-01', kind: 'reinvest', quantity: '5', price: '12', amount: '60' })
      ],
      []
    );
    expect(out.lines.map((l) => l.kind)).toEqual(['buy', 'reinvest']);
    expect(out.endQuantity.toString()).toBe('105');
    expect(out.invested.toString()).toBe('1000');
    expect(out.reinvested.toString()).toBe('60');
    // Sold whole at cost: nothing realised, so the 60 is in the pool.
    const sold = buildSecurityRegister(
      [
        event(),
        event({ id: 'e-2', date: '2013-06-01', kind: 'reinvest', quantity: '5', price: '12', amount: '60' }),
        event({ id: 'e-3', date: '2013-09-01', kind: 'sell', quantity: '105', price: '10.0952381', amount: '1060' })
      ],
      []
    );
    expect(sold.realisedGain.toString()).toBe('0');
  });

  it('a two-for-one split doubles the units and moves neither the cost nor the value', () => {
    const out = buildSecurityRegister(
      [
        event(),
        event({ id: 'e-2', date: '2013-06-01', kind: 'split', quantity: '2', price: null, amount: '0', splitFrom: '1' })
      ],
      [point('2013-03-01', '12'), point('2013-09-01', '7')]
    );
    const split = out.lines.find((l) => l.kind === 'split');
    expect(split?.quantityAfter.toString()).toBe('200');
    expect(split?.amount.toString()).toBe('0');
    // Worth 100 x 12 the day before and the day of the split.
    expect(split?.runningValue.toString()).toBe('1200');
    expect(split?.ratio?.to.toString()).toBe('2');
    expect(split?.ratio?.from.toString()).toBe('1');
    // The later price is a price per NEW unit: 200 x 7.
    expect(out.endValue.toString()).toBe('1400');
    expect(out.invested.toString()).toBe('1000');
  });

  it('after a split, a sale leaves at the pooled cost of the NEW units', () => {
    const out = buildSecurityRegister(
      [
        event(),
        event({ id: 'e-2', date: '2013-06-01', kind: 'split', quantity: '2', price: null, amount: '0', splitFrom: '1' }),
        event({ id: 'e-3', date: '2013-09-01', kind: 'sell', quantity: '100', price: '6', amount: '600' })
      ],
      []
    );
    // Half the units, half the 1000 cost: realised 600 - 500.
    expect(out.realisedGain.toString()).toBe('100');
    expect(out.endQuantity.toString()).toBe('100');
    expect(out.skipped.soldMoreThanHeld).toBe(0);
  });

  it('a one-for-ten consolidation is the same fold the other way', () => {
    const out = buildSecurityRegister(
      [
        event(),
        event({ id: 'e-2', date: '2013-06-01', kind: 'split', quantity: '1', price: null, amount: '0', splitFrom: '10' })
      ],
      [point('2013-03-01', '12')]
    );
    expect(out.endQuantity.toString()).toBe('10');
    expect(out.endValue.toString()).toBe('1200');
  });

  it('a split that does not say its old side changes nothing and still shows', () => {
    const out = buildSecurityRegister(
      [event(), event({ id: 'e-2', date: '2013-06-01', kind: 'split', quantity: '2', price: null, amount: '0' })],
      []
    );
    expect(out.endQuantity.toString()).toBe('100');
    expect(out.lines.map((l) => l.kind)).toEqual(['buy', 'split']);
  });
});
