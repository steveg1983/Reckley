import { describe, it, expect } from 'vitest';
import {
  addDays,
  addMonths,
  handMadeKey,
  patternSubjectOf,
  selectExpectedItems,
  type ExpectedSourceTransaction,
} from './expectedItems';
import { normalisePayeeKey } from './recurringDetection';
import { recurringAnswerKey } from './suggestionDismissals';
import type { ExpectedPlanItem, ExpectedSay } from '../types';
import { compareText } from './localeFormat';

/**
 * The owner's say about one occurrence, and items made by hand (owner, 2 Dec
 * 2026). Every payee and figure invented: the repo is public.
 */

const ACCOUNT = 'acc-current';
const SAVINGS = 'acc-savings';
const TODAY = '2026-12-02';

const on = (day: string): Date => {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(y, m - 1, d);
};

const monthly = (description: string, amount: number, lastDay: string, count: number): ExpectedSourceTransaction[] => {
  const dayOfMonth = Number(lastDay.slice(8, 10));
  return Array.from({ length: count }, (_, i) => ({
    accountId: ACCOUNT,
    description,
    amount,
    date: on(addMonths(lastDay, i - (count - 1), dayOfMonth)),
    type: amount < 0 ? 'expense' : 'income',
    category: 'cat-bills',
  }));
};

const confirm = (description: string, direction: 'in' | 'out' = 'out'): string =>
  recurringAnswerKey(ACCOUNT, direction, normalisePayeeKey(description));

const row = (description: string, amount: number, day: string, accountId = ACCOUNT): ExpectedSourceTransaction => ({
  accountId, description, amount, date: on(day), type: amount < 0 ? 'expense' : 'income',
});

const item = (overrides: Partial<ExpectedPlanItem> = {}): ExpectedPlanItem => ({
  id: 'item-1',
  accountId: ACCOUNT,
  counterpartAccountId: null,
  description: 'Window cleaner',
  amountMinor: 2000,
  direction: 'out',
  categoryId: null,
  firstDate: '2026-12-10',
  repeats: 'none',
  endsOn: null,
  ...overrides,
});

let sayCounter = 0;
const say = (overrides: Partial<ExpectedSay>): ExpectedSay => ({
  id: `say-${++sayCounter}`,
  accountId: ACCOUNT,
  patternSubject: null,
  expectedItemId: null,
  occurrenceDate: TODAY,
  say: 'skip',
  amountMinor: null,
  ...overrides,
});

const PATTERN_SUBJECT = 'out::energy co';
const energy = (): ExpectedSourceTransaction[] => monthly('ENERGY CO', -60, '2026-11-15', 6);

const select = (
  transactions: ExpectedSourceTransaction[],
  options: { confirmed?: string[]; handMade?: ExpectedPlanItem[]; says?: ExpectedSay[]; until?: string; accountId?: string | null } = {}
) => selectExpectedItems({
  transactions,
  confirmedKeys: new Set(options.confirmed ?? []),
  today: TODAY,
  until: options.until ?? addDays(TODAY, 30),
  accountId: options.accountId === null ? undefined : (options.accountId ?? ACCOUNT),
  handMade: options.handMade,
  says: options.says,
  compareLabels: compareText,
});

describe('the pattern subject', () => {
  it('is the pattern key without its account prefix', () => {
    expect(patternSubjectOf(`${ACCOUNT}::out::energy co`, ACCOUNT)).toBe(PATTERN_SUBJECT);
    const items = select(energy(), { confirmed: [confirm('ENERGY CO')] });
    expect(patternSubjectOf(items.expected[0].patternKey ?? '', ACCOUNT)).toBe(PATTERN_SUBJECT);
  });
});

describe('a say about one occurrence of a confirmed pattern', () => {
  it('skip this one: out of the forecast, listed apart for the undo, the next one untouched', () => {
    const items = select(energy(), {
      confirmed: [confirm('ENERGY CO')],
      says: [say({ patternSubject: PATTERN_SUBJECT, occurrenceDate: '2026-12-15', say: 'skip' })],
      until: '2027-01-31',
    });
    expect(items.expected.map(i => i.date)).toEqual(['2027-01-15']);
    expect(items.skipped.map(i => [i.date, i.say?.say])).toEqual([['2026-12-15', 'skip']]);
  });

  it('change this one: exact, never "about", and the figure it replaced is kept', () => {
    const items = select(energy(), {
      confirmed: [confirm('ENERGY CO')],
      says: [say({ patternSubject: PATTERN_SUBJECT, occurrenceDate: '2026-12-15', say: 'amount', amountMinor: 7550 })],
      until: '2027-01-31',
    });
    expect(items.expected.map(i => [i.date, i.amount, i.about, i.changedFrom])).toEqual([
      ['2026-12-15', -75.5, false, -60],
      ['2027-01-15', -60, false, null],
    ]);
  });

  it('put back a dropped one: counted again, as late', () => {
    const transactions = monthly('ENERGY CO', -60, '2026-10-20', 6);
    const without = select(transactions, { confirmed: [confirm('ENERGY CO')] });
    expect(without.dropped.map(i => i.date)).toEqual(['2026-11-20']);
    const kept = select(transactions, {
      confirmed: [confirm('ENERGY CO')],
      says: [say({ patternSubject: PATTERN_SUBJECT, occurrenceDate: '2026-11-20', say: 'keep' })],
    });
    expect(kept.dropped).toEqual([]);
    expect(kept.expected.map(i => [i.date, i.state, i.say?.say ?? null])).toEqual([
      ['2026-11-20', 'late', 'keep'],
      ['2026-12-20', 'upcoming', null],
    ]);
  });

  it('skip a dropped one: listed as skipped, not as dropped', () => {
    const items = select(monthly('ENERGY CO', -60, '2026-10-20', 6), {
      confirmed: [confirm('ENERGY CO')],
      says: [say({ patternSubject: PATTERN_SUBJECT, occurrenceDate: '2026-11-20', say: 'skip' })],
    });
    expect(items.dropped).toEqual([]);
    expect(items.skipped.map(i => i.date)).toEqual(['2026-11-20']);
  });

  it('a say follows its occurrence when the computed date moves, within half the rhythm', () => {
    // Said about the 15th; a late payment re-anchored the rhythm on the 17th.
    const transactions = [...monthly('ENERGY CO', -60, '2026-10-15', 5), row('ENERGY CO', -60, '2026-11-17')];
    const items = select(transactions, {
      confirmed: [confirm('ENERGY CO')],
      says: [say({ patternSubject: PATTERN_SUBJECT, occurrenceDate: '2026-12-15', say: 'skip' })],
    });
    expect(items.skipped.map(i => i.date)).toEqual(['2026-12-17']);
    expect(items.expected).toEqual([]);
  });

  it('a say that reaches no occurrence does nothing', () => {
    const items = select(energy(), {
      confirmed: [confirm('ENERGY CO')],
      says: [say({ patternSubject: PATTERN_SUBJECT, occurrenceDate: '2026-12-01', say: 'skip' })],
    });
    expect(items.skipped).toEqual([]);
    expect(items.expected.map(i => i.date)).toEqual(['2026-12-15']);
  });

  it('a say about another account, or a different payee, is not this one', () => {
    const items = select(energy(), {
      confirmed: [confirm('ENERGY CO')],
      says: [
        say({ accountId: SAVINGS, patternSubject: PATTERN_SUBJECT, occurrenceDate: '2026-12-15' }),
        say({ patternSubject: 'out::water co', occurrenceDate: '2026-12-15' }),
      ],
    });
    expect(items.skipped).toEqual([]);
  });
});

describe('items made by hand', () => {
  it('a one-off after today is expected on its day, at its exact amount', () => {
    const items = select([], { handMade: [item()] });
    expect(items.expected.map(i => [i.key, i.source, i.date, i.amount, i.about, i.state])).toEqual([
      [handMadeKey('item-1'), 'hand', '2026-12-10', -20, false, 'upcoming'],
    ]);
    expect(items.handMadeCount).toBe(1);
  });

  it('a monthly item repeats on the calendar-month rule, up to its end date', () => {
    const items = select([], {
      handMade: [item({ firstDate: '2026-12-31', repeats: 'monthly', endsOn: '2027-03-01' })],
      until: '2027-12-31',
    });
    expect(items.expected.map(i => i.date)).toEqual(['2026-12-31', '2027-01-31', '2027-02-28']);
  });

  it('an expected transfer shows in both accounts, each leg its own way round', () => {
    const plan = item({ counterpartAccountId: SAVINGS, description: 'To savings', amountMinor: 10000 });
    const current = select([], { handMade: [plan] });
    const savings = select([], { handMade: [plan], accountId: SAVINGS });
    expect(current.expected.map(i => [i.accountId, i.amount, i.kind, i.counterpartAccountId])).toEqual([
      [ACCOUNT, -100, 'transfer', SAVINGS],
    ]);
    expect(savings.expected.map(i => [i.accountId, i.amount, i.kind, i.counterpartAccountId])).toEqual([
      [SAVINGS, 100, 'transfer', ACCOUNT],
    ]);
  });

  it('a say about a hand-made occurrence is obeyed, on both legs of a transfer', () => {
    const plan = item({ counterpartAccountId: SAVINGS, repeats: 'monthly' });
    const says = [say({ expectedItemId: 'item-1', occurrenceDate: '2026-12-10', say: 'skip' })];
    const everywhere = select([], { handMade: [plan], says, accountId: null, until: '2027-01-31' });
    expect(everywhere.skipped.map(i => [i.accountId, i.date])).toEqual([
      [ACCOUNT, '2026-12-10'],
      [SAVINGS, '2026-12-10'],
    ]);
    expect(everywhere.expected.map(i => i.date)).toEqual(['2027-01-10', '2027-01-10']);
  });
});

describe('when a real row meets a hand-made item', () => {
  it('the same account, direction and amount to the penny, from three days before to five after', () => {
    expect(select([row('Anything', -20, '2026-12-07')], { handMade: [item()] }).expected).toEqual([]);
    expect(select([row('Anything', -20, '2026-12-15')], { handMade: [item()] }).expected).toEqual([]);
    // A day outside the window either side is not it.
    expect(select([row('Anything', -20, '2026-12-06')], { handMade: [item()] }).expected).toHaveLength(1);
    expect(select([row('Anything', -20, '2026-12-16')], { handMade: [item()] }).expected).toHaveLength(1);
  });

  it('a penny out, a different direction or another account is not it', () => {
    expect(select([row('Anything', -20.01, '2026-12-10')], { handMade: [item()] }).expected).toHaveLength(1);
    expect(select([row('Anything', 20, '2026-12-10')], { handMade: [item()] }).expected).toHaveLength(1);
    expect(select([row('Anything', -20, '2026-12-10', SAVINGS)], { handMade: [item()] }).expected).toHaveLength(1);
  });

  it('another amount under the same wording still meets it, and is said once', () => {
    const items = select([row('WINDOW CLEANER 0412', -22, '2026-12-04')], { handMade: [item({ firstDate: '2026-12-01' })] });
    expect(items.expected).toEqual([]);
    expect(items.metDifferently.map(m => [m.item.date, m.item.amount, m.actualAmount])).toEqual([
      ['2026-12-01', -20, -22],
    ]);
  });

  it('a changed amount is the figure the penny is matched against', () => {
    const says = [say({ expectedItemId: 'item-1', occurrenceDate: '2026-12-10', say: 'amount', amountMinor: 2500 })];
    expect(select([row('Anything', -25, '2026-12-10')], { handMade: [item()], says }).expected).toEqual([]);
    expect(select([row('Anything', -20, '2026-12-10')], { handMade: [item()], says }).expected).toHaveLength(1);
  });

  it('two candidates: the nearer date wins, and the other row stays free', () => {
    const items = select(
      [row('First', -20, '2026-12-08'), row('Second', -20, '2026-12-11')],
      { handMade: [item(), item({ id: 'item-2', firstDate: '2026-12-13' })] }
    );
    // The 11th is nearer the 10th than the 8th is, so it meets the first item;
    // the 8th is five days before the 13th, outside the second's window.
    expect(items.expected.map(i => [i.itemId, i.date])).toEqual([['item-2', '2026-12-13']]);
  });

  it('one row meets one occurrence, and one occurrence takes one row', () => {
    const weekly = item({ firstDate: '2026-12-07', repeats: 'weekly', endsOn: '2026-12-14' });
    const one = select([row('Anything', -20, '2026-12-10')], { handMade: [weekly] });
    // The 10th is three days from the 7th and four from the 14th: it meets the 7th only.
    expect(one.expected.map(i => i.date)).toEqual(['2026-12-14']);
    const two = select([row('A', -20, '2026-12-08'), row('B', -20, '2026-12-09')], { handMade: [item()] });
    expect(two.expected).toEqual([]);
  });

  it('an unmet occurrence ages like a pattern\'s: late for a week, then dropped', () => {
    const items = select([], { handMade: [item({ firstDate: '2026-11-20', repeats: 'weekly' })] });
    expect(items.dropped.map(i => i.date)).toEqual(['2026-11-20']);
    expect(items.expected.slice(0, 2).map(i => [i.date, i.state])).toEqual([
      ['2026-11-27', 'late'],
      ['2026-12-04', 'upcoming'],
    ]);
  });
});
