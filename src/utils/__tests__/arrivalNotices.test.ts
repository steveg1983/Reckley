import { describe, it, expect } from 'vitest';
import type { Transaction } from '../../types';
import { toDecimal } from '../decimal';
import { arrivalNotices, recentPayments, type LargePaymentRule } from '../arrivalNotices';

const accounts = new Map([
  ['gbp', { name: 'Synthetic Current', currency: 'GBP' }],
  ['eur', { name: 'Synthetic Euro', currency: 'EUR' }],
  ['xxx', { name: 'Synthetic Other', currency: 'XXX' }],
]);

// Two euro to the pound, so a wrong or missing conversion shows.
const rule: LargePaymentRule = {
  enabled: true,
  threshold: 500,
  currency: 'GBP',
  rateOf: (currency) => (currency === 'GBP' ? toDecimal(1) : currency === 'EUR' ? toDecimal('0.5') : null),
};

let made = 0;
const row = (over: Partial<Transaction> = {}): Transaction => ({
  id: `t${++made}`,
  date: new Date('2026-05-10T00:00:00.000Z'),
  description: 'CORNER SHOP',
  amount: -10,
  type: 'expense',
  category: 'cat',
  accountId: 'gbp',
  ...over,
});
const titles = (rows: Transaction[], all = rows, with_ = rule, onlyLarge = false): string[] =>
  arrivalNotices(rows, all, accounts, with_, onlyLarge).map((notice) => notice.title);

describe('large payments', () => {
  it('warns at the amount chosen and above, never below, and opens the row', () => {
    expect(titles([row({ amount: -499.99 })])).toEqual(['New Transaction']);
    const large = row({ id: 'big', amount: -500 });
    expect(arrivalNotices([large], [large], accounts, rule)).toEqual([expect.objectContaining({
      title: 'Large Payment', amount: -500, currency: 'GBP', actionUrl: '/accounts/gbp?txn=big',
    })]);
    expect(titles([row({ amount: -900 })], [], { ...rule, threshold: 1000 })).toEqual(['New Transaction']);
  });

  it('says it for the bank’s rows as for typed ones', () => {
    expect(titles([row({ amount: -900, needsReview: true })])).toEqual(['Large Payment']);
  });

  it('is only about money going out, and not between the person’s own accounts', () => {
    expect(titles([row({ amount: 900, type: 'income' })])).toEqual(['New Transaction']);
    expect(titles([row({ amount: 900 })])).toEqual(['New Transaction']);
    expect(titles([row({ amount: -900, type: 'transfer' })])).toEqual(['New Transaction']);
    expect(titles([row({ amount: -900, linkedTransferId: 'other' })])).toEqual(['New Transaction']);
  });

  it('obeys the switch', () => {
    expect(titles([row({ amount: -900 })], [], { ...rule, enabled: false })).toEqual(['New Transaction']);
  });

  it('measures another currency at its rate, and does not guess without one', () => {
    expect(titles([row({ amount: -999, accountId: 'eur' })])).toEqual(['New Transaction']);
    expect(titles([row({ amount: -1000, accountId: 'eur' })])).toEqual(['Large Payment']);
    expect(titles([row({ amount: -9000, accountId: 'xxx' })])).toEqual(['New Transaction']);
  });

  it('is all that is said of rows that came in while the app was shut', () => {
    expect(titles([row(), row({ amount: -900 })], [], rule, true)).toEqual(['Large Payment']);
  });
});

describe('many at once', () => {
  it('says up to three each, and more than three in one line that opens their account', () => {
    expect(titles([row(), row(), row()])).toHaveLength(3);
    const four = [row(), row(), row(), row()];
    expect(arrivalNotices(four, four, accounts, rule)).toEqual([expect.objectContaining({
      title: '4 New Transactions', description: 'In Synthetic Current', actionUrl: '/accounts/gbp',
    })]);
  });

  it('counts large ones apart, and names how many accounts', () => {
    const rows = [
      ...Array.from({ length: 5 }, () => row()),
      ...Array.from({ length: 4 }, (_, i) => row({ amount: -1000, accountId: i % 2 ? 'gbp' : 'eur' })),
    ];
    const notices = arrivalNotices(rows, rows, accounts, rule);
    expect(notices.map((n) => n.title)).toEqual(['5 New Transactions', '4 Large Payments']);
    expect(notices[1]).toMatchObject({ description: 'In 2 accounts, each £500.00 or more', actionUrl: '/accounts' });
  });
});

describe('a possible duplicate', () => {
  const first = row({ id: 'first', amount: -12.5 });
  const second = (over: Partial<Transaction> = {}): Transaction => row({ amount: -12.5, ...over });
  const said = (next: Transaction): string[] => titles([next], [first, next]);

  it('is the same words and pence in the same account, within a day', () => {
    expect(said(second())).toEqual(['Possible Duplicate Transaction']);
    expect(said(second({ date: new Date('2026-05-11T00:00:00.000Z') }))).toEqual(['Possible Duplicate Transaction']);
  });

  it('is not one in another account, two days off, a penny out, or in other words', () => {
    expect(said(second({ accountId: 'eur' }))).toEqual(['New Transaction']);
    expect(said(second({ date: new Date('2026-05-12T00:00:00.000Z') }))).toEqual(['New Transaction']);
    expect(said(second({ amount: -12.51 }))).toEqual(['New Transaction']);
    expect(said(second({ description: 'BAKER' }))).toEqual(['New Transaction']);
  });

  it('is not asked of a row the bank or a file brought', () => {
    expect(said(second({ needsReview: true }))).toEqual(['New Transaction']);
  });
});

it('recent payments are those of the last 31 days, going out', () => {
  const rows = [
    row({ id: 'edge', date: new Date('2026-04-30T00:00:00.000Z') }),
    row({ id: 'old', date: new Date('2026-04-29T00:00:00.000Z') }),
    row({ id: 'in', amount: 10, type: 'income' }),
  ];
  expect(recentPayments(rows, '2026-05-31').map((r) => r.id)).toEqual(['edge']);
});
