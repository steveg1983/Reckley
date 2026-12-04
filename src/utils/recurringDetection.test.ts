import { describe, it, expect } from 'vitest';
import {
  detectRecurring,
  normalisePayeeKey,
  recurringDirectionOf,
  stepRecurringDate,
  MIN_PAYMENTS,
} from './recurringDetection';

/**
 * The detection's honesty rules, instrumented (Design handover 17 Aug §2):
 * the evidence IS the confidence, irregular says so in words, a habit is not
 * a subscription, and stopped is a statement rather than an absence.
 *
 * Every payee, date and figure invented — the repo is public.
 */

const NOW = new Date(2026, 7, 17);

const D = (y: number, m: number, d: number): Date => new Date(y, m - 1, d);

let nextId = 0;
const expense = (
  description: string,
  amount: number,
  date: Date,
  accountId = 'acc-1',
  category?: string
) => ({
  id: `t-${nextId++}`,
  accountId,
  description,
  amount: -Math.abs(amount),
  date,
  type: 'expense' as const,
  category,
});

/** A monthly run: same figure on the same day-of-month. */
const monthlyRun = (
  description: string,
  amount: number,
  from: Date,
  months: number,
  category?: string
) =>
  Array.from({ length: months }, (_, i) =>
    expense(description, amount, D(from.getFullYear(), from.getMonth() + 1 + i, from.getDate()), 'acc-1', category));

describe('detectRecurring — what qualifies', () => {
  it('finds a monthly subscription and states its evidence', () => {
    const rows = monthlyRun('FLIXWATCH.COM 4029', 7.99, D(2025, 9, 3), 12);
    const [found] = detectRecurring(rows, NOW);

    expect(found).toBeDefined();
    expect(found.cadence).toBe('monthly');
    expect(found.count).toBe(12);
    expect(found.amount.toNumber()).toBe(7.99);
    // ×12 exactly — Decimal, not float drift.
    expect(found.annualEquivalent.toNumber()).toBe(95.88);
    expect(found.firstDate).toEqual(D(2025, 9, 3));
    expect(found.lastDate).toEqual(D(2026, 8, 3));
    expect(found.stopped).toBe(false);
    // Next expected: one calendar month on, on the same day. The expectation
    // moved from "about a month" to the exact day on 2 Dec 2026, when the
    // median-days step (which put this on 2 Sep or 3 Sep by the median's
    // rounding) gave way to the one calendar-aware stepping rule.
    expect(found.nextExpected).toEqual(D(2026, 9, 3));
  });

  it(`needs ${MIN_PAYMENTS} qualifying payments — two of anything is a coincidence`, () => {
    const rows = monthlyRun('GYMBOX', 25, D(2026, 6, 1), 2);
    expect(detectRecurring(rows, NOW)).toHaveLength(0);
  });

  it('a shop with a different figure every visit is a habit, not a commitment', () => {
    // Weekly rhythm, but no two consecutive amounts agree → no sustained run.
    const rows = [31.42, 58.1, 24.99, 47.05, 39.6, 52.75].map((amount, i) =>
      expense('MIDTOWN GROCER', amount, D(2026, 6, 1 + i * 7)));
    expect(detectRecurring(rows, NOW)).toHaveLength(0);
  });

  it('reference numbers do not split one payee into many', () => {
    const rows = [
      expense('STREAMCO 1001', 9.5, D(2026, 5, 10)),
      expense('STREAMCO 2002', 9.5, D(2026, 6, 10)),
      expense('STREAMCO 3003', 9.5, D(2026, 7, 10)),
    ];
    const found = detectRecurring(rows, NOW);
    expect(found).toHaveLength(1);
    expect(found[0].count).toBe(3);
  });

  it('a standing order is detected as a TRANSFER, never as a payment', () => {
    // Moved 2 Dec 2026: this said transfers never qualify. The owner ruled
    // that a forecast must count the standing order to savings, so it is
    // detected, and kept apart as its own kind: still not a commitment.
    const rows = monthlyRun('To Savings', 200, D(2026, 1, 1), 8)
      .map(row => ({ ...row, type: 'transfer' as const }));
    const found = detectRecurring(rows, NOW);
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({ kind: 'transfer', direction: 'out', cadence: 'monthly', amountsVary: false });
    expect(found[0].key).toContain('::transfer::');
  });

  it('same-day duplicates are not a rhythm', () => {
    const day = D(2026, 7, 1);
    const rows = [
      expense('SPLIT BILL', 10, day),
      expense('SPLIT BILL', 10, day),
      expense('SPLIT BILL', 10, day),
    ];
    expect(detectRecurring(rows, NOW)).toHaveLength(0);
  });
});

describe('detectRecurring — the price change', () => {
  it('a new sustained figure is reported with its date and annual impact', () => {
    const rows = [
      ...monthlyRun('FLIXWATCH.COM', 10.99, D(2025, 9, 3), 6),
      ...monthlyRun('FLIXWATCH.COM', 12.99, D(2026, 3, 3), 6),
    ];
    const [found] = detectRecurring(rows, NOW);

    expect(found.amount.toNumber()).toBe(12.99);
    expect(found.priceChange).not.toBeNull();
    expect(found.priceChange?.from.toNumber()).toBe(10.99);
    expect(found.priceChange?.to.toNumber()).toBe(12.99);
    expect(found.priceChange?.when).toEqual(D(2026, 3, 3));
    // +£2.00 a month is +£24.00 a year — the handover's own example shape.
    expect(found.priceChange?.annualDelta.toNumber()).toBe(24);
  });

  it('a one-off odd amount drops out without inventing a price change', () => {
    const rows = [
      ...monthlyRun('FLIXWATCH.COM', 10.99, D(2025, 11, 3), 4),
      expense('FLIXWATCH.COM', 3.5, D(2026, 3, 15)), // a partial-month top-up
      ...monthlyRun('FLIXWATCH.COM', 10.99, D(2026, 4, 3), 4),
    ];
    const [found] = detectRecurring(rows, NOW);

    expect(found.count).toBe(8); // the top-up is not part of the pattern
    expect(found.priceChange).toBeNull();
    expect(found.amount.toNumber()).toBe(10.99);
  });
});

describe('detectRecurring — cadence honesty', () => {
  it('a weekly figure annualises at 52', () => {
    const rows = Array.from({ length: 8 }, (_, i) =>
      expense('LUNCH CLUB', 5, D(2026, 5, 1 + i * 7)));
    const [found] = detectRecurring(rows, NOW);
    expect(found.cadence).toBe('weekly');
    expect(found.annualEquivalent.toNumber()).toBe(260);
  });

  it('an in-between rhythm is IRREGULAR and says so in words, never rounded to monthly', () => {
    // Every 5 weeks — the handover's own example of what must not say "monthly".
    const rows = Array.from({ length: 5 }, (_, i) =>
      expense('FIVE WEEK CLUB', 20, new Date(D(2026, 1, 1).getTime() + i * 35 * 86_400_000)));
    const [found] = detectRecurring(rows, NOW);
    expect(found.cadence).toBe('irregular');
    expect(found.cadenceLabel).toBe('roughly every 5 weeks');
  });

  it('a rhythm the dates do not hold to is not called regular', () => {
    // Same amount, but gaps of 7, 30 and 90 days: no honest cadence word fits.
    const base = D(2026, 1, 1).getTime();
    const offsets = [0, 7, 37, 127, 134];
    const rows = offsets.map(days =>
      expense('SOMETIMES CLUB', 15, new Date(base + days * 86_400_000)));
    const [found] = detectRecurring(rows, NOW);
    expect(found.cadence).toBe('irregular');
  });
});

describe('detectRecurring — stopped is a band, not an absence', () => {
  it('silence past two rhythms marks the pattern stopped, with no next expected', () => {
    const rows = monthlyRun('OLD PAPER', 6.5, D(2025, 6, 1), 6); // last: Nov 2025
    const [found] = detectRecurring(rows, NOW);
    expect(found.stopped).toBe(true);
    expect(found.nextExpected).toBeNull();
    expect(found.lastDate).toEqual(D(2025, 11, 1));
  });

  it('a payment a few days late is NOT pronounced dead', () => {
    // Last paid 20 days ago on a monthly rhythm — inside two rhythms.
    const rows = monthlyRun('STILL RUNNING', 9.99, D(2025, 12, 28), 8); // last: Jul 28
    const [found] = detectRecurring(rows, NOW);
    expect(found.stopped).toBe(false);
  });
});

describe('detectRecurring — a renamed payee is still one commitment', () => {
  /**
   * The owner's own case (18 Aug): a maintenance payment running for years
   * under one wording, re-labelled longer by the bank mid-stream — same
   * account, figure, category and day-of-month. Payees invented; the shape
   * is his.
   */
  const rename = () => [
    ...monthlyRun('ACME LTD', 250, D(2025, 9, 3), 8, 'cat-maintenance'),      // to Apr 2026
    ...monthlyRun('ACME LTD PROPERTY MAINT', 250, D(2026, 5, 3), 4, 'cat-maintenance'), // May–Aug
  ];

  it('stitches the two labels into ONE pattern with the whole history', () => {
    const found = detectRecurring(rename(), NOW);
    expect(found).toHaveLength(1);
    const [d] = found;
    expect(d.count).toBe(12);
    expect(d.firstDate).toEqual(D(2025, 9, 3));
    expect(d.lastDate).toEqual(D(2026, 8, 3));
    expect(d.stopped).toBe(false);
    expect(d.cadence).toBe('monthly');
    // The newest label is the identity the reader recognises…
    expect(d.description).toBe('ACME LTD PROPERTY MAINT');
    // …and the evidence names where the earlier payments lived.
    expect(d.formerLabels).toEqual(['ACME LTD']);
    // A verdict stored under EITHER label finds this pattern.
    expect(d.payeeKeys).toEqual([
      normalisePayeeKey('ACME LTD PROPERTY MAINT'),
      normalisePayeeKey('ACME LTD'),
    ]);
  });

  it('the stitched-away label does not also appear as a stopped pattern', () => {
    const found = detectRecurring(rename(), NOW);
    expect(found.filter(d => d.stopped)).toHaveLength(0);
  });

  it('a verdict given under the OLD label still vouches the stitched pattern', () => {
    const oldKey = normalisePayeeKey('ACME LTD');
    const [d] = detectRecurring(rename(), NOW, {
      isVouched: (_account, _direction, payeeKey) => payeeKey === oldKey,
    });
    expect(d).toBeDefined();
    expect(d.payeeKeys).toContain(oldKey);
  });

  it('two unrelated payees that merely share a figure and category never stitch', () => {
    // One subscription cancelled, another started next month at the same
    // price, same broad category — different wording, so two patterns.
    const rows = [
      ...monthlyRun('FLIXWATCH.COM', 9.99, D(2025, 9, 3), 8, 'cat-subs'),
      ...monthlyRun('MOUSEHOUSE PLUS', 9.99, D(2026, 5, 3), 4, 'cat-subs'),
    ];
    const found = detectRecurring(rows, NOW);
    expect(found).toHaveLength(2);
    expect(found.every(d => d.formerLabels.length === 0)).toBe(true);
  });

  it('a different category at the joint blocks the stitch', () => {
    const rows = [
      ...monthlyRun('ACME LTD', 250, D(2025, 9, 3), 8, 'cat-maintenance'),
      ...monthlyRun('ACME LTD PROPERTY MAINT', 250, D(2026, 5, 3), 4, 'cat-insurance'),
    ];
    expect(detectRecurring(rows, NOW)).toHaveLength(2);
  });

  it('a gap where the rhythm paused between the labels blocks the stitch', () => {
    const rows = [
      ...monthlyRun('ACME LTD', 250, D(2025, 6, 3), 6, 'cat-maintenance'),   // to Nov 2025
      ...monthlyRun('ACME LTD PROPERTY MAINT', 250, D(2026, 5, 3), 4, 'cat-maintenance'), // 6-month hole
    ];
    const found = detectRecurring(rows, NOW);
    expect(found).toHaveLength(2);
  });

  it('overlapping labels are two payees, not a rename', () => {
    const rows = [
      ...monthlyRun('ACME LTD', 250, D(2025, 9, 3), 12, 'cat-maintenance'),
      ...monthlyRun('ACME LTD PROPERTY MAINT', 250, D(2026, 5, 10), 4, 'cat-maintenance'),
    ];
    const found = detectRecurring(rows, NOW);
    expect(found).toHaveLength(2);
  });

  it('a twice-renamed payee stitches the whole chain', () => {
    const rows = [
      ...monthlyRun('ACME', 250, D(2025, 5, 3), 4, 'cat-maintenance'),               // to Aug 2025
      ...monthlyRun('ACME LTD', 250, D(2025, 9, 3), 8, 'cat-maintenance'),           // to Apr 2026
      ...monthlyRun('ACME LTD PROPERTY MAINT', 250, D(2026, 5, 3), 4, 'cat-maintenance'),
    ];
    const found = detectRecurring(rows, NOW);
    expect(found).toHaveLength(1);
    expect(found[0].count).toBe(16);
    expect(found[0].formerLabels).toEqual(['ACME', 'ACME LTD']);
  });
});

describe('detectRecurring — a payee the user vouched for is read leniently', () => {
  const vouchAll = { isVouched: () => true };

  it('varying amounts at a vouched payee are a pattern; unvouched they are a habit', () => {
    // A retainer whose figure moves — no two consecutive amounts agree —
    // on a monthly rhythm.
    const rows = [280, 310, 265, 290, 305, 275].map((amount, i) =>
      expense('HOME CARE SERVICES', amount, D(2026, 2 + i, 3)));

    expect(detectRecurring(rows, NOW)).toHaveLength(0);

    const [d] = detectRecurring(rows, NOW, vouchAll);
    expect(d).toBeDefined();
    expect(d.relaxed).toBe(true);
    expect(d.count).toBe(6);
    expect(d.cadence).toBe('monthly');
    // The figure shown is simply the latest payment's…
    expect(d.amount.toNumber()).toBe(275);
    // …and no price change is invented between unsustained figures.
    expect(d.priceChange).toBeNull();
  });

  it('two payments are enough once vouched — but still classified honestly', () => {
    const rows = [
      expense('HOME CARE SERVICES', 280, D(2026, 6, 3)),
      expense('HOME CARE SERVICES', 295, D(2026, 7, 3)),
    ];
    expect(detectRecurring(rows, NOW)).toHaveLength(0);
    const [d] = detectRecurring(rows, NOW, vouchAll);
    expect(d).toBeDefined();
    expect(d.count).toBe(2);
    expect(d.cadence).toBe('monthly');
  });

  it('one payment shows nothing, vouched or not — a rhythm needs two points', () => {
    const rows = [expense('HOME CARE SERVICES', 280, D(2026, 7, 3))];
    expect(detectRecurring(rows, NOW, vouchAll)).toHaveLength(0);
  });

  it('a vouched payee whose runs already qualify keeps the strict reading and its price change', () => {
    const rows = [
      ...monthlyRun('FLIXWATCH.COM', 10.99, D(2025, 9, 3), 6),
      ...monthlyRun('FLIXWATCH.COM', 12.99, D(2026, 3, 3), 6),
    ];
    const [d] = detectRecurring(rows, NOW, vouchAll);
    expect(d.relaxed).toBe(false);
    expect(d.priceChange).not.toBeNull();
  });
});

describe('recurringDirectionOf', () => {
  it('matches the grouping: negative is out, positive is in', () => {
    expect(recurringDirectionOf(-9.99)).toBe('out');
    expect(recurringDirectionOf(1200)).toBe('in');
  });
});

describe('normalisePayeeKey', () => {
  it('collapses digits and punctuation to the payee identity', () => {
    expect(normalisePayeeKey('NETFLIX.COM 4029')).toBe(normalisePayeeKey('netflix com 5817'));
  });

  it('an all-digit description keeps its raw form rather than collapsing to nothing', () => {
    expect(normalisePayeeKey('40291234')).toBe('40291234');
  });
});

describe('stepRecurringDate: the one stepping rule (owner, 2 Dec 2026)', () => {
  it('steps a monthly pattern by calendar months on its day, clamped to a short month', () => {
    expect(stepRecurringDate(D(2026, 11, 5), 1, 'monthly', 30.5)).toEqual(D(2026, 12, 5));
    expect(stepRecurringDate(D(2026, 11, 5), 3, 'monthly', 30.5)).toEqual(D(2027, 2, 5));
    expect(stepRecurringDate(D(2027, 1, 31), 1, 'monthly', 31)).toEqual(D(2027, 2, 28));
    expect(stepRecurringDate(D(2027, 1, 31), 2, 'monthly', 31)).toEqual(D(2027, 3, 31));
  });

  it('steps an annual pattern by years, and anything else by its median in whole days', () => {
    expect(stepRecurringDate(D(2024, 2, 29), 1, 'annual', 365)).toEqual(D(2025, 2, 28));
    expect(stepRecurringDate(D(2026, 10, 20), 2, 'weekly', 7)).toEqual(D(2026, 11, 3));
    // Across the October clock change, still a local calendar day.
    expect(stepRecurringDate(D(2026, 10, 24), 1, 'irregular', 9.6)).toEqual(D(2026, 11, 3));
  });

  it('is what nextExpected is: a monthly debit on the 5th is next due on the 5th, not the 4th or 6th', () => {
    // 5 Jun to 5 Nov: intervals of 30 and 31 days, a median of 31, which the
    // old median step put on 6 Dec while the register said 5 Dec.
    const rows = monthlyRun('WATER BOARD', 40, D(2026, 6, 5), 6);
    const [found] = detectRecurring(rows, D(2026, 11, 20));
    expect(found.nextExpected).toEqual(D(2026, 12, 5));
  });
});

describe('one payee, several commitments (owner, 4 Dec 2026)', () => {
  /** Three payments a month under one name: the 4th, the 16th and the 20th. */
  const threeAMonth = (months: number, category = 'cat-tv') => [
    ...monthlyRun('TELLYBOX', 6, D(2026, 2, 4), months, category),
    ...monthlyRun('TELLYBOX', 2.5, D(2026, 2, 16), months, category),
    ...monthlyRun('TELLYBOX', 14.99, D(2026, 2, 20), months - 1, category),
  ];
  const figures = (found: ReturnType<typeof detectRecurring>) =>
    found.map(d => d.amount.toNumber()).sort((a, b) => a - b);

  it('three figures on three days are three monthly patterns, each on its own day', () => {
    const found = detectRecurring(threeAMonth(7), NOW);
    expect(figures(found)).toEqual([2.5, 6, 14.99]);
    expect(found.every(d => d.cadence === 'monthly')).toBe(true);
    const next = Object.fromEntries(found.map(d => [d.amount.toNumber(), d.nextExpected]));
    expect(next[6]).toEqual(D(2026, 9, 4));
    expect(next[2.5]).toEqual(D(2026, 9, 16));
    expect(next[14.99]).toEqual(D(2026, 8, 20));
  });

  it('each has a key of its own, one payee, and the figures that are its own', () => {
    const found = detectRecurring(threeAMonth(7), NOW);
    expect(found.map(d => d.key).sort()).toEqual([
      'acc-1::out::tellybox::@14.99',
      'acc-1::out::tellybox::@2.50',
      'acc-1::out::tellybox::@6.00',
    ]);
    expect(new Set(found.map(d => d.payeeKey))).toEqual(new Set(['tellybox']));
    expect(found.find(d => d.amount.toNumber() === 6)?.amountKeys).toEqual(['6.00']);
  });

  it('needs no vouching: each is a steady figure on a steady day', () => {
    expect(detectRecurring(threeAMonth(4), NOW)).toHaveLength(3);
  });

  it('a price that changed is one pattern with a price change, never two lanes', () => {
    const rows = [
      ...monthlyRun('FLIXWATCH', 9.99, D(2025, 10, 3), 6),
      ...monthlyRun('FLIXWATCH', 10.99, D(2026, 4, 3), 5),
    ];
    const found = detectRecurring(rows, NOW);
    expect(found).toHaveLength(1);
    expect(found[0].key).toBe('acc-1::out::flixwatch');
    expect(found[0].amountKeys).toBeNull();
    expect(found[0].priceChange?.to.toNumber()).toBe(10.99);
  });

  it('a price change inside one lane stays in that lane', () => {
    const rows = [
      ...monthlyRun('TELLYBOX', 6, D(2026, 2, 4), 7),
      ...monthlyRun('TELLYBOX', 14.99, D(2026, 2, 20), 3),
      ...monthlyRun('TELLYBOX', 16.99, D(2026, 5, 20), 3),
    ];
    const found = detectRecurring(rows, NOW);
    expect(figures(found)).toEqual([6, 16.99]);
    const dearer = found.find(d => d.amount.toNumber() === 16.99);
    expect(dearer?.priceChange?.from.toNumber()).toBe(14.99);
    expect(dearer?.key).toBe('acc-1::out::tellybox::@14.99');
    expect(dearer?.amountKeys).toEqual(['14.99', '16.99']);
  });

  it('the first payment at a new price joins the lane whose day it lands on', () => {
    const rows = [...threeAMonth(6), expense('TELLYBOX', 3, D(2026, 8, 16), 'acc-1', 'cat-tv')];
    const found = detectRecurring(rows, NOW);
    expect(found).toHaveLength(3);
    const lane = found.find(d => d.amount.toNumber() === 2.5);
    // The old figure stands until the new one repeats, but the row is the lane's.
    expect(lane?.amountKeys).toEqual(['2.50', '3.00']);
  });

  it('an early stray at the same figure is left out, not allowed to break the rhythm', () => {
    const rows = [...threeAMonth(6), expense('TELLYBOX', 2.5, D(2026, 2, 9), 'acc-1', 'cat-tv')];
    const found = detectRecurring(rows, NOW);
    expect(figures(found)).toEqual([2.5, 6, 14.99]);
    expect(found.find(d => d.amount.toNumber() === 2.5)?.firstDate).toEqual(D(2026, 2, 16));
  });

  it('a later row the bank relabelled is taken into its lane', () => {
    const rows = [
      ...threeAMonth(6),
      expense('TELLYBOX LONDON', 6, D(2026, 8, 4), 'acc-1', 'cat-tv'),
      expense('TELLYBOX LONDON', 2.5, D(2026, 8, 16), 'acc-1', 'cat-tv'),
    ];
    const found = detectRecurring(rows, NOW);
    expect(found).toHaveLength(3);
    const lane = found.find(d => d.amount.toNumber() === 6);
    expect(lane?.lastDate).toEqual(D(2026, 8, 4));
    expect(lane?.description).toBe('TELLYBOX LONDON');
    expect(lane?.payeeKeys).toEqual(['tellybox', 'tellybox london']);
    expect(lane?.formerLabels).toEqual([]);
  });

  it('a relabelled row filed elsewhere, or unfiled, is not taken', () => {
    const rows = [
      ...threeAMonth(6),
      expense('TELLYBOX LONDON', 6, D(2026, 8, 4), 'acc-1', 'cat-other'),
      expense('TELLYBOX LONDON', 2.5, D(2026, 8, 16)),
    ];
    const found = detectRecurring(rows, NOW);
    expect(found.find(d => d.amount.toNumber() === 6)?.lastDate).toEqual(D(2026, 7, 4));
    expect(found.find(d => d.amount.toNumber() === 2.5)?.lastDate).toEqual(D(2026, 7, 16));
  });

  it('a row under words that share nothing is never taken, whatever its figure', () => {
    const rows = [...threeAMonth(6), expense('CORNER SHOP', 6, D(2026, 8, 4), 'acc-1', 'cat-tv')];
    const found = detectRecurring(rows, NOW);
    expect(found.find(d => d.amount.toNumber() === 6)?.lastDate).toEqual(D(2026, 7, 4));
  });

  it('a shop where two figures happen to repeat, on no rhythm, is not split', () => {
    const rows = [
      expense('BEAN COUNTER', 3.2, D(2026, 3, 2)),
      expense('BEAN COUNTER', 6.4, D(2026, 3, 9)),
      expense('BEAN COUNTER', 3.2, D(2026, 3, 12)),
      expense('BEAN COUNTER', 6.4, D(2026, 4, 28)),
      expense('BEAN COUNTER', 3.2, D(2026, 5, 30)),
      expense('BEAN COUNTER', 6.4, D(2026, 6, 3)),
    ];
    expect(detectRecurring(rows, NOW).filter(d => d.amountKeys !== null)).toEqual([]);
  });

  it('confirming the payee confirms its lanes together: a verdict is stored per payee', () => {
    const asked: string[] = [];
    detectRecurring(threeAMonth(6), NOW, {
      isVouched: (_account, _direction, payeeKey) => {
        asked.push(payeeKey);
        return true;
      },
    });
    expect(new Set(asked)).toEqual(new Set(['tellybox']));
  });
});
