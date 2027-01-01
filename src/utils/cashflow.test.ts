import { describe, expect, it } from 'vitest';
import type { Account, Category, Transaction, TransactionSplit } from '../types';
import { buildCashflow, countCashflow, isCashAccount, type Cashflow, type CashflowInput } from './cashflow';
import { toDecimal } from './decimal';

/** The owner's own examples, 1 Jan 2027. Every name and figure invented. */
const account = (id: string, type: Account['type'], over: Partial<Account> = {}): Account => ({
  id, name: id, type, balance: 0, currency: 'GBP', lastUpdated: new Date(2026, 0, 1), openingBalance: 0,
  openingBalanceDate: new Date(2020, 0, 1), ...over,
});
const ACCOUNTS: Account[] = [
  account('Current', 'current', { openingBalance: 1000 }),
  account('Savings', 'savings', { openingBalance: 500 }),
  account('Dollars', 'checking', { currency: 'USD' }),
  account('Broker', 'investment'),
  account('Broker cash', 'current', { parentAccountId: 'Broker', openingBalance: 9000 }),
  account('Business loan', 'loan'),
  account('Card', 'credit'),
];
const CATEGORIES: Category[] = [
  { id: 'type-expense', name: 'Expense', type: 'expense', level: 'type' },
  { id: 'food', name: 'Food', type: 'expense', level: 'sub', parentId: 'type-expense' },
  { id: 'shop', name: 'Groceries', type: 'expense', level: 'detail', parentId: 'food' },
  { id: 'pay', name: 'Salary', type: 'income', level: 'detail' },
  { id: 'adjust', name: 'Account Adjustment', type: 'both', level: 'detail', isRevaluationCategory: true },
  ...ACCOUNTS.map((entry): Category => ({ id: `to-${entry.id}`, name: `To ${entry.id}`, type: 'both', level: 'detail', isTransferCategory: true, accountId: entry.id })),
];
let next = 0;
const row = (accountId: string, amount: number, category: string, over: Partial<Transaction> = {}): Transaction => ({
  id: `t${next += 1}`, accountId, amount, category, description: 'row', date: new Date(2026, 2, 10),
  type: category.startsWith('to-') ? 'transfer' : amount >= 0 ? 'income' : 'expense', ...over,
});

const run = (transactions: Transaction[], over: Partial<CashflowInput> = {}): Cashflow => buildCashflow({
  accounts: ACCOUNTS, cashIds: new Set(ACCOUNTS.filter(isCashAccount).map(entry => entry.id)), transactions, splits: [], categories: CATEGORIES,
  range: { from: new Date(2026, 2, 1), to: new Date(2026, 3, 30, 23, 59) }, today: '2026-06-15', displayCurrency: 'GBP',
  rateOn: () => toDecimal(0.5), ...over,
});
const lines = (flow: Cashflow): Record<string, number> =>
  Object.fromEntries(flow.groups.flatMap(group => group.lines.map(line => [`${group.label} > ${line.label}`, line.side === 'in' ? line.total : -line.total])));
const addsUp = (flow: Cashflow): void => {
  expect(flow.opening + flow.started + flow.in - flow.out + flow.exchange).toBeCloseTo(flow.closing, 2);
  expect(flow.unexplained).toBe(0);
};

describe('which accounts are cash', () => {
  it('is current and savings accounts that stand on their own', () => {
    expect(ACCOUNTS.filter(isCashAccount).map(entry => entry.id)).toEqual(['Current', 'Savings', 'Dollars']);
  });
});

describe('cashflow', () => {
  it('is nothing for current to savings', () => {
    const flow = run([row('Current', -200, 'to-Savings'), row('Savings', 200, 'to-Current')]);
    expect([flow.in, flow.out, flow.groups]).toEqual([0, 0, []]);
    expect([flow.opening, flow.closing]).toEqual([1500, 1500]);
  });

  it('counts a payment filed as a transfer out of cash, by the account it went to', () => {
    const flow = run([row('Current', -300, 'to-Business loan'), row('Business loan', 300, 'to-Current')]);
    expect(lines(flow)).toEqual({ 'To your other accounts > Business loan': -300 });
    expect(flow.closing).toBe(1200);
    addsUp(flow);
  });

  it('ignores an investment’s own cash until it reaches a real current account', () => {
    expect(run([row('Broker cash', 700, 'pay')]).in).toBe(0);
    const flow = run([row('Broker cash', -700, 'to-Current'), row('Current', 700, 'to-Broker cash')]);
    expect(lines(flow)).toEqual({ 'From your other accounts > Broker cash': 700 });
  });

  it('counts the card when it is paid, not what was bought with it', () => {
    const flow = run([row('Card', -80, 'shop'), row('Current', -80, 'to-Card'), row('Card', 80, 'to-Current')]);
    expect(lines(flow)).toEqual({ 'Credit card payments > Card': -80 });
  });

  it('takes money back off its category, and keeps what has no category', () => {
    const flow = run([row('Current', -100, 'shop'), row('Current', 30, 'shop'), row('Current', -5, ''), row('Current', 2000, 'pay')]);
    expect(lines(flow)).toEqual({ 'Food > Groceries': -70, 'No category yet > No category yet': -5, 'Salary > Salary': 2000 });
    addsUp(flow);
  });

  it('calls an adjustment by its own category, on each side it moved the cash', () => {
    const flow = run([row('Current', -500, 'adjust'), row('Current', 450, 'adjust')]);
    expect([flow.in, flow.out, flow.groups.map(group => group.label)]).toEqual([450, 500, ['Account Adjustment', 'Account Adjustment']]);
    addsUp(flow);
  });

  it('reads a split by its lines, a transfer among them', () => {
    const parent = row('Current', -100, '', { isSplit: true });
    const splits: TransactionSplit[] = [
      { id: 'a', transactionId: parent.id, category: 'shop', amount: -40, sortOrder: 0 },
      { id: 'b', transactionId: parent.id, category: 'to-Savings', amount: -60, sortOrder: 1 },
    ];
    const flow = run([parent, row('Savings', 60, 'to-Current')], { splits });
    expect(lines(flow)).toEqual({ 'Food > Groceries': -40 });
    addsUp(flow);
    // Lines that do not come to the payment are said, never hidden.
    expect(run([parent], { splits: [splits[0]] }).unexplained).toBe(-60);
  });

  it('says so when a move between cash accounts has only one side, and when its sides fall in two months', () => {
    expect(lines(run([row('Current', -200, 'to-Savings')]))).toEqual({
      'Between these accounts, one side only > Between these accounts, one side only': -200,
    });
    // A pair that does cancel out is not listed with the one that does not.
    const paired = run([
      row('Current', -200, 'to-Savings'),
      row('Current', -75, 'to-Savings', { id: 'left', linkedTransferId: 'right' }),
      row('Savings', 75, 'to-Current', { id: 'right', linkedTransferId: 'left' }),
    ]);
    expect(paired.groups[0].lines[0].rows.map(entry => entry.amount)).toEqual([-200]);
    addsUp(paired);

    const flow = run([
      row('Current', -200, 'to-Savings', { date: new Date(2026, 2, 31) }),
      row('Savings', 200, 'to-Current', { date: new Date(2026, 3, 1) }),
    ]);
    expect(flow.months.map(month => [month.key, month.in, month.out, month.closing])).toEqual([
      ['2026-03', 0, 200, 1300], ['2026-04', 200, 0, 1500],
    ]);
    addsUp(flow);
  });

  it('carries each month’s close into the next, and leaves out what is dated after today', () => {
    const flow = run([
      row('Current', -50, 'shop', { date: new Date(2026, 1, 1) }),
      row('Current', -10, 'shop'), row('Current', -20, 'shop', { date: new Date(2026, 3, 2) }),
      row('Current', -999, 'shop', { date: new Date(2026, 3, 20) }),
    ], { today: '2026-04-10' });
    expect(flow.opening).toBe(1450);
    expect(flow.months.map(month => month.closing)).toEqual([1440, 1420]);
    addsUp(flow);
  });

  it('names an account’s opening balance when it began inside the period', () => {
    const accounts = ACCOUNTS.map(entry => entry.id === 'Savings' ? { ...entry, openingBalanceDate: new Date(2026, 3, 5) } : entry);
    const flow = run([], { accounts });
    expect([flow.opening, flow.started, flow.closing]).toEqual([1000, 500, 1500]);
    addsUp(flow);
    // All time has nothing before it, so every opening balance is a beginning.
    const all = run([], { range: { from: null, to: null } });
    expect([all.opening, all.started, all.closing]).toEqual([0, 1500, 1500]);
    addsUp(all);
  });

  it('puts a moving exchange rate on its own line, and leaves out a currency with none', () => {
    const dollars = ACCOUNTS.map(entry => entry.id === 'Dollars' ? { ...entry, openingBalance: 100 } : entry);
    const moving = run([row('Dollars', -20, 'shop')], {
      accounts: dollars, rateOn: (_, day) => toDecimal(day < '2026-04-01' ? 0.5 : 0.75),
    });
    expect([moving.opening, moving.out, moving.exchange, moving.closing]).toEqual([1550, 10, 20, 1560]);
    addsUp(moving);

    const unrated = run([row('Dollars', -20, 'shop')], { accounts: dollars, rateOn: () => null });
    expect([unrated.withoutRate, unrated.out, unrated.closing]).toEqual([['Dollars'], 0, 1500]);
  });

  it('counts only the lines asked for, and keeps what is left out so it still adds up', () => {
    const flow = run([
      row('Current', 900, 'pay'), row('Current', -60, 'shop'), row('Current', -300, 'to-Business loan'), row('Current', -25, 'to-Card'),
      row('Current', 400, 'to-Broker'),
    ]);
    const counted = countCashflow(flow, line => line.kind !== 'transfers');
    // A card payment is spending: leaving transfers out does not take it away.
    expect([counted.in, counted.out]).toEqual([900, 85]);
    expect([counted.leftOutOfIn, counted.leftOutOfOut]).toEqual([400, 300]);
    expect(counted.months).toEqual([{ in: 900, out: 85 }, { in: 0, out: 0 }]);
    expect(flow.opening + counted.in + counted.leftOutOfIn - counted.out - counted.leftOutOfOut).toBe(flow.closing);
  });
});
