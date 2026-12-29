import { describe, it, expect, vi } from 'vitest';
import { addDays, addMonths, selectExpectedItems, type ExpectedItem, type ExpectedSourceTransaction } from './expectedItems';
import { canEnterNow, entryDefaults, planEntry, writeEntry } from './expectedEntry';
import { FUTURE_DATE_MESSAGE } from './futureDate';
import { normalisePayeeKey } from './recurringDetection';
import { recurringAnswerKey } from './suggestionDismissals';
import type { Category, ExpectedPlanItem, Transaction } from '../types';
import { compareText } from './localeFormat';

/**
 * "Enter it now" (owner, 2 Dec 2026): an expected occurrence due today or
 * earlier, written as one real row that remembers where it came from. Every
 * payee and figure invented: the repo is public.
 */

const ACCOUNT = 'acc-current';
const SAVINGS = 'acc-savings';
const TODAY = '2026-12-02';

const on = (day: string): Date => {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(y, m - 1, d);
};

const item = (overrides: Partial<ExpectedPlanItem> = {}): ExpectedPlanItem => ({
  id: 'item-1',
  accountId: ACCOUNT,
  counterpartAccountId: null,
  description: 'Window cleaner',
  amountMinor: 2000,
  direction: 'out',
  categoryId: 'cat-home',
  firstDate: '2026-11-25',
  repeats: 'none',
  endsOn: null,
  ...overrides,
});

/** One account's answer, or every account's when `accountId` is null. */
const select = (transactions: ExpectedSourceTransaction[], handMade: ExpectedPlanItem[], confirmed: string[] = [], accountId: string | null = ACCOUNT) =>
  selectExpectedItems({
    transactions,
    confirmedKeys: new Set(confirmed),
    today: TODAY,
    until: addDays(TODAY, 60),
    accountId: accountId ?? undefined,
    handMade,
    compareLabels: compareText,
  });

const categories: Category[] = [
  { id: 'cat-to-savings', name: 'To Savings', type: 'both', level: 'detail', isTransferCategory: true, accountId: SAVINGS },
  { id: 'cat-from-current', name: 'From Current', type: 'both', level: 'detail', isTransferCategory: true, accountId: ACCOUNT },
] as Category[];

/** The row a plan would write, as the ledger hands it back. */
const asStored = (row: Omit<Transaction, 'id'>, id: string): ExpectedSourceTransaction => ({ ...row, id });

const occurrence = (items: ExpectedItem[], date: string): ExpectedItem => {
  const found = items.find(candidate => candidate.date === date);
  if (!found) throw new Error(`no occurrence on ${date}`);
  return found;
};

describe('which occurrences can be entered', () => {
  it('due today or late, yes; after today, never, whatever a screen asks', () => {
    const listed = select([], [item({ firstDate: '2026-11-28', repeats: 'monthly' })]).expected;
    const late = occurrence(listed, '2026-11-28');
    const upcoming = occurrence(listed, '2026-12-28');
    expect(canEnterNow(late, TODAY)).toBe(true);
    expect(canEnterNow(upcoming, TODAY)).toBe(false);

    const refused = planEntry({ item: upcoming, date: TODAY, amount: '20.00', today: TODAY, categories });
    expect(refused.ok).toBe(false);
    // Even an occurrence whose state was tampered with is refused by its date.
    const forged = planEntry({ item: { ...upcoming, state: 'due' }, date: TODAY, amount: '20.00', today: TODAY, categories });
    expect(forged.ok).toBe(false);
  });

  it('a dropped one only once it is put back, and never a skipped one', () => {
    const dropped = select([], [item({ firstDate: '2026-11-10' })]).dropped[0];
    expect(dropped.state).toBe('dropped');
    expect(canEnterNow(dropped, TODAY)).toBe(false);
    expect(canEnterNow({ ...dropped, state: 'late', say: { id: 's', say: 'keep' } }, TODAY)).toBe(true);
    expect(canEnterNow({ ...dropped, state: 'late', say: { id: 's', say: 'skip' } }, TODAY)).toBe(false);
  });

  it('the date may be moved to today or earlier, never after today', () => {
    const late = select([], [item()]).expected[0];
    expect(entryDefaults(late)).toEqual({ date: '2026-11-25', amount: '20.00', otherAmount: '' });
    const ahead = planEntry({ item: late, date: '2026-12-03', amount: '20.00', today: TODAY, categories });
    expect(ahead).toEqual({ ok: false, field: 'date', message: FUTURE_DATE_MESSAGE });
    const zero = planEntry({ item: late, date: TODAY, amount: '0', today: TODAY, categories });
    expect(zero.ok ? null : zero.field).toBe('amount');
  });
});

describe('the row it writes', () => {
  it('one unticked row in the occurrence\'s account, with its words, category and amount, remembering the occurrence', () => {
    const late = select([], [item()]).expected[0];
    const plan = planEntry({ item: late, date: '2026-11-26', amount: '20.00', today: TODAY, categories });
    if (!plan.ok) throw new Error(plan.message);
    expect(plan.rows).toHaveLength(1);
    expect(plan.rows[0]).toMatchObject({
      description: 'Window cleaner',
      amount: -20,
      type: 'expense',
      category: 'cat-home',
      accountId: ACCOUNT,
      cleared: false,
      origin: 'expected',
      originExpectedItemId: 'item-1',
      originPatternSubject: null,
      originOccurrenceDate: '2026-11-25',
    });
  });

  it('a transfer is both sides, each filed under the other account, both remembering it', () => {
    const late = select([], [item({ counterpartAccountId: SAVINGS, description: 'Saving', amountMinor: 10000 })]).expected[0];
    const plan = planEntry({ item: late, date: '2026-11-25', amount: '100.00', today: TODAY, categories });
    if (!plan.ok) throw new Error(plan.message);
    expect(plan.rows.map(row => [row.accountId, row.amount, row.type, row.category, row.transferAccountId, row.originExpectedItemId])).toEqual([
      [ACCOUNT, -100, 'transfer', 'cat-to-savings', SAVINGS, 'item-1'],
      [SAVINGS, 100, 'transfer', 'cat-from-current', ACCOUNT, 'item-1'],
    ]);
  });
});

describe('an entered row retires the occurrence it came from', () => {
  it('a hand-made item, entered a week early at another amount and in other words, is met; its later dates stay', () => {
    const plan = item({ repeats: 'monthly' });
    const before = select([], [plan]);
    expect(before.expected.map(i => i.date)).toEqual(['2026-11-25', '2026-12-25', '2027-01-25']);

    const entered = planEntry({ item: before.expected[0], date: '2026-11-18', amount: '25.00', today: TODAY, categories });
    if (!entered.ok) throw new Error(entered.message);
    const stored = asStored({ ...entered.rows[0], description: 'Paid the cleaner early' }, 'tx-1');
    const after = select([stored], [plan]);
    expect(after.expected.map(i => i.date)).toEqual(['2026-12-25', '2027-01-25']);
    expect(after.metDifferently).toEqual([]);

    // Without the memory, the same row is outside the meeting window and meets nothing.
    const forgotten = select([{ ...stored, origin: null, originExpectedItemId: null, originOccurrenceDate: null }], [plan]);
    expect(forgotten.expected.map(i => i.date)).toEqual(['2026-11-25', '2026-12-25', '2027-01-25']);
  });

  it('a confirmed pattern\'s occurrence, entered in other words at another amount, is met', () => {
    const history: ExpectedSourceTransaction[] = Array.from({ length: 6 }, (_, i) => ({
      accountId: ACCOUNT,
      description: 'ENERGY CO',
      amount: -60,
      date: on(addMonths('2026-10-28', i - 5, 28)),
      type: 'expense',
      category: 'cat-bills',
    }));
    const confirmed = [recurringAnswerKey(ACCOUNT, 'out', normalisePayeeKey('ENERGY CO'))];
    const before = select(history, [], confirmed);
    const due = occurrence(before.expected, '2026-11-28');
    expect(due.state).toBe('late');
    expect(due.categoryId).toBe('cat-bills');

    const entered = planEntry({ item: due, date: '2026-11-30', amount: '71.10', today: TODAY, categories });
    if (!entered.ok) throw new Error(entered.message);
    expect(entered.rows[0].originPatternSubject).toBe('out::energy co');
    const stored = asStored({ ...entered.rows[0], description: 'Gas and electric' }, 'tx-2');
    const after = select([...history, stored], [], confirmed);
    expect(after.expected.map(i => i.date)).not.toContain('2026-11-28');
    expect(after.expected.map(i => i.date)).toContain('2026-12-28');
  });

  it('an entered transfer retires both legs', () => {
    const plan = item({ counterpartAccountId: SAVINGS, description: 'Saving', amountMinor: 10000 });
    const before = select([], [plan], [], null);
    expect(before.expected.map(i => i.accountId).sort()).toEqual([ACCOUNT, SAVINGS]);
    const entered = planEntry({
      item: before.expected.find(i => i.accountId === ACCOUNT) as ExpectedItem,
      date: '2026-11-20', amount: '90.00', today: TODAY, categories,
    });
    if (!entered.ok) throw new Error(entered.message);
    const after = select(entered.rows.map((row, i) => asStored(row, `tx-${i}`)), [plan], [], null);
    expect(after.expected).toEqual([]);
  });

  it('a row that remembers another item, or sits in another account, retires nothing', () => {
    const plan = item();
    const elsewhere: ExpectedSourceTransaction = {
      accountId: SAVINGS, description: 'x', amount: -1, date: on('2026-11-01'), type: 'expense',
      origin: 'expected', originExpectedItemId: 'item-1', originOccurrenceDate: '2026-11-25', id: 'tx-9',
    };
    const other: ExpectedSourceTransaction = { ...elsewhere, accountId: ACCOUNT, originExpectedItemId: 'item-2', id: 'tx-10' };
    expect(select([elsewhere, other], [plan]).expected.map(i => i.date)).toEqual(['2026-11-25']);
  });
});

describe('writing it', () => {
  const written = (row: Omit<Transaction, 'id'>, id: string): Transaction => ({ ...row, id });

  it('links the two sides of a transfer', async () => {
    const plan = planEntry({
      item: select([], [item({ counterpartAccountId: SAVINGS })]).expected[0],
      date: TODAY, amount: '20.00', today: TODAY, categories,
    });
    if (!plan.ok) throw new Error(plan.message);
    let n = 0;
    const addTransaction = vi.fn(async (row: Omit<Transaction, 'id'>) => written(row, `tx-${++n}`));
    const linkTransferPair = vi.fn(async () => ({}));
    const deleteTransaction = vi.fn(async () => ({}));
    const rows = await writeEntry(plan.rows, { addTransaction, linkTransferPair, deleteTransaction });
    expect(rows.map(row => row.id)).toEqual(['tx-1', 'tx-2']);
    expect(linkTransferPair).toHaveBeenCalledWith('tx-1', 'tx-2');
    expect(deleteTransaction).not.toHaveBeenCalled();
  });

  it('both or neither: a link that fails takes both rows back out', async () => {
    const plan = planEntry({
      item: select([], [item({ counterpartAccountId: SAVINGS })]).expected[0],
      date: TODAY, amount: '20.00', today: TODAY, categories,
    });
    if (!plan.ok) throw new Error(plan.message);
    let n = 0;
    const addTransaction = vi.fn(async (row: Omit<Transaction, 'id'>) => written(row, `tx-${++n}`));
    const linkTransferPair = vi.fn(async () => { throw new Error('refused'); });
    const deleteTransaction = vi.fn(async () => ({}));
    await expect(writeEntry(plan.rows, { addTransaction, linkTransferPair, deleteTransaction })).rejects.toThrow('refused');
    expect(deleteTransaction.mock.calls.map(call => call[0])).toEqual(['tx-2', 'tx-1']);
  });
});
