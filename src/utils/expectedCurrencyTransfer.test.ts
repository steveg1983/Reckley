import { describe, it, expect } from 'vitest';
import { addDays, addMonths, selectExpectedItems, type ExpectedItem, type ExpectedSourceTransaction } from './expectedItems';
import { entryDefaults, planEntry } from './expectedEntry';
import { normalisePayeeKey } from './recurringDetection';
import { recurringAnswerKey } from './suggestionDismissals';
import { compareText } from './localeFormat';
import type { ExpectedPlanItem, ExpectedSay } from '../types';

/**
 * An expected transfer between currencies (owner, 29 Dec 2026): each side has
 * its own figure, in its own account's currency. Every figure invented.
 */

const POUNDS = 'acc-pounds';
const DOLLARS = 'acc-dollars';
const TODAY = '2026-12-02';

const on = (day: string): Date => {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(y, m - 1, d);
};

const transfer = (overrides: Partial<ExpectedPlanItem> = {}): ExpectedPlanItem => ({
  id: 'item-1',
  accountId: POUNDS,
  counterpartAccountId: DOLLARS,
  description: 'Holiday money',
  amountMinor: 10000,
  counterpartAmountMinor: 12500,
  direction: 'out',
  categoryId: null,
  firstDate: '2026-12-01',
  repeats: 'none',
  endsOn: null,
  ...overrides,
});

const say = (overrides: Partial<ExpectedSay>): ExpectedSay => ({
  id: 'say-1',
  accountId: POUNDS,
  patternSubject: null,
  expectedItemId: 'item-1',
  occurrenceDate: '2026-12-01',
  say: 'amount',
  amountMinor: null,
  ...overrides,
});

const row = (accountId: string, description: string, amount: number, day: string): ExpectedSourceTransaction =>
  ({ accountId, description, amount, date: on(day), type: amount < 0 ? 'expense' : 'income' });

const select = (options: {
  transactions?: ExpectedSourceTransaction[]; handMade?: ExpectedPlanItem[]; says?: ExpectedSay[]; confirmed?: string[]; accountId?: string;
}) => selectExpectedItems({
  transactions: options.transactions ?? [],
  confirmedKeys: new Set(options.confirmed ?? []),
  today: TODAY,
  until: addDays(TODAY, 40),
  accountId: options.accountId,
  handMade: options.handMade,
  says: options.says,
  compareLabels: compareText,
});

const side = (items: ExpectedItem[], accountId: string): ExpectedItem => {
  const found = items.find(item => item.accountId === accountId);
  if (!found) throw new Error(`nothing expected in ${accountId}`);
  return found;
};

describe('one made by hand', () => {
  it('is its own figure in each account, and the far side is "about"', () => {
    const { expected } = select({ handMade: [transfer()] });
    expect(side(expected, POUNDS)).toMatchObject({ amount: -100, about: false, counterpartAmount: 125 });
    expect(side(expected, DOLLARS)).toMatchObject({ amount: 125, about: true, counterpartAmount: 100 });
  });

  it('inside one currency nothing changed: one figure, both sides exact', () => {
    const { expected } = select({ handMade: [transfer({ counterpartAmountMinor: null })] });
    expect(side(expected, DOLLARS)).toMatchObject({ amount: 100, about: false, counterpartAmount: null });
  });

  it('a changed amount carries both sides, whichever account it was said in', () => {
    const inPounds = select({ handMade: [transfer()], says: [say({ amountMinor: 20000, counterpartAmountMinor: 25500 })] }).expected;
    expect(side(inPounds, POUNDS)).toMatchObject({ amount: -200, changedFrom: -100, counterpartAmount: 255 });
    expect(side(inPounds, DOLLARS)).toMatchObject({ amount: 255, changedFrom: 125, counterpartAmount: 200 });

    const inDollars = select({ handMade: [transfer()], says: [say({ accountId: DOLLARS, amountMinor: 25500, counterpartAmountMinor: 20000 })] }).expected;
    expect(side(inDollars, POUNDS).amount).toBe(-200);
    expect(side(inDollars, DOLLARS).amount).toBe(255);
  });

  it('a figure said about one side alone never lands on the other', () => {
    const { expected } = select({ handMade: [transfer()], says: [say({ amountMinor: 20000 })] });
    expect(side(expected, POUNDS).amount).toBe(-200);
    expect(side(expected, DOLLARS)).toMatchObject({ amount: 125, changedFrom: null });
  });

  it('a skip is both sides', () => {
    const answer = select({ handMade: [transfer()], says: [say({ say: 'skip' })] });
    expect(answer.expected).toEqual([]);
    expect(answer.skipped).toHaveLength(2);
  });
});

describe('when each side is met', () => {
  it('the far side by a row close to the estimate, said once at what it came to; the near side only to the penny', () => {
    const met = select({
      handMade: [transfer()],
      transactions: [row(POUNDS, 'FX PROVIDER', -100, '2026-12-01'), row(DOLLARS, 'INCOMING WIRE', 121.4, '2026-12-02')],
    });
    expect(met.expected).toEqual([]);
    expect(met.metDifferently.map(m => [m.item.accountId, m.actualAmount])).toEqual([[DOLLARS, 121.4]]);

    const nearMiss = select({ handMade: [transfer()], transactions: [row(POUNDS, 'FX PROVIDER', -99, '2026-12-01')] });
    expect(nearMiss.expected.map(item => item.accountId).sort()).toEqual([DOLLARS, POUNDS].sort());
  });

  it('not by a row further from the estimate than the rate would take it, nor by money going the other way', () => {
    const { expected } = select({
      handMade: [transfer()],
      transactions: [row(DOLLARS, 'INCOMING WIRE', 118, '2026-12-01'), row(DOLLARS, 'A SHOP', -125, '2026-12-01')],
    });
    expect(side(expected, DOLLARS).state).toBe('late');
  });

  it('an exact match elsewhere has first claim on the row', () => {
    const refund = transfer({
      id: 'item-2', accountId: DOLLARS, counterpartAccountId: null, counterpartAmountMinor: null,
      description: 'Refund', amountMinor: 12400, direction: 'in', firstDate: '2026-12-02',
    });
    const { expected } = select({
      handMade: [transfer(), refund], transactions: [row(DOLLARS, 'INCOMING', 124, '2026-12-01')],
    });
    expect(expected.filter(item => item.accountId === DOLLARS).map(item => item.itemId)).toEqual(['item-1']);
  });
});

describe('a confirmed pattern between currencies', () => {
  const pairs = (): ExpectedSourceTransaction[] => Array.from({ length: 5 }, (_, i) => {
    const day = on(addMonths('2026-11-20', i - 4, 20));
    return [
      { id: `out-${i}`, linkedTransferId: `in-${i}`, accountId: POUNDS, description: 'TO DOLLARS', amount: -100, date: day, type: 'transfer' },
      { id: `in-${i}`, linkedTransferId: `out-${i}`, accountId: DOLLARS, description: 'FROM POUNDS', amount: 125, date: day, type: 'transfer' },
    ];
  }).flat();
  const confirmed = [
    recurringAnswerKey(POUNDS, 'out', normalisePayeeKey('TO DOLLARS')),
    recurringAnswerKey(DOLLARS, 'in', normalisePayeeKey('FROM POUNDS')),
  ];

  it('an amount said about one side leaves the other alone; a skip is about both', () => {
    const before = select({ transactions: pairs(), confirmed }).expected;
    const pounds = side(before, POUNDS);
    expect(pounds.counterpartAmount).toBe(125);
    const about = { expectedItemId: null, patternSubject: pounds.key.replace(`${POUNDS}::`, ''), occurrenceDate: pounds.date };

    const changed = select({ transactions: pairs(), confirmed, says: [say({ ...about, amountMinor: 15000 })] }).expected;
    expect(side(changed, POUNDS).amount).toBe(-150);
    expect(side(changed, DOLLARS)).toMatchObject({ amount: 125, say: null });

    const skipped = select({ transactions: pairs(), confirmed, says: [say({ ...about, say: 'skip' })] }).skipped;
    expect(skipped.map(item => item.accountId).sort()).toEqual([DOLLARS, POUNDS].sort());
  });

  it('knows the other side when one account alone is asked about', () => {
    expect(side(select({ transactions: pairs(), confirmed, accountId: DOLLARS }).expected, DOLLARS).counterpartAmount).toBe(100);
  });
});

describe('entering one now', () => {
  const plan = (from: string, amount: string, otherAmount: string) => planEntry({
    item: side(select({ handMade: [transfer()] }).expected, from),
    date: '2026-12-01', amount, otherAmount, today: TODAY, categories: [],
  });

  it('starts from both figures', () => {
    expect(entryDefaults(side(select({ handMade: [transfer()] }).expected, DOLLARS)))
      .toEqual({ date: '2026-12-01', amount: '125.00', otherAmount: '100.00' });
  });

  it('writes each side at the figure given, with one rate on both, from either account', () => {
    for (const answer of [plan(POUNDS, '100', '124.50'), plan(DOLLARS, '124.50', '100')]) {
      if (!answer.ok) throw new Error(answer.message);
      expect(Object.fromEntries(answer.rows.map(r => [r.accountId, r.amount]))).toEqual({ [POUNDS]: -100, [DOLLARS]: 124.5 });
      for (const written of answer.rows) {
        expect(written.metadata).toMatchObject({ fx: { rate: '1.245', source: 'manual' } });
        expect(written.originExpectedItemId).toBe('item-1');
      }
    }
  });

  it('asks for the other side and does not guess it', () => {
    const answer = plan(POUNDS, '100', '');
    expect(answer.ok ? null : answer.field).toBe('otherAmount');
  });
});
