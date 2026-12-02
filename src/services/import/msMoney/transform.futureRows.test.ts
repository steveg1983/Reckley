import { describe, it, expect } from 'vitest';
import { transformMsMoneyExport, type MnyExport, type MnyTransaction } from './transform';
import { toDecimal } from '../../../utils/decimal';

/**
 * The Microsoft Money migration and rows dated after today (owner, 1-2 Dec
 * 2026). A row Money holds for a day that has not come is LEFT OUT, whole,
 * with everything it is joined to, and LISTED; and every figure derived from
 * the rows follows what is written. "Today" is the local day of the import's
 * own instant, which is noon UTC here so the day is the same in any zone.
 *
 * A synthetic plan: no real Money file is in the repo, and none may be added.
 * Every name and figure is invented.
 */

const NOW = '2026-12-02T12:00:00.000Z';
const TODAY = '2026-12-02';
const LATER = '2026-12-09';

const row = (over: Partial<MnyTransaction> & Pick<MnyTransaction, 'id' | 'accountId' | 'amount'>): MnyTransaction => ({
  date: '2026-11-01',
  categoryId: null,
  payeeId: null,
  memo: null,
  ref: null,
  clearedStatus: 0,
  linkAccountId: null,
  role: 'standalone',
  ...over,
});

/**
 * Three accounts. Each reconstructed balance is opening + every top-level row
 * in it, as the reader sums them (split lines are inside their parent).
 */
function file(transactions: MnyTransaction[]): MnyExport {
  const accounts = [
    { id: 1, name: 'Synthetic Current', moneyType: 'bank', openingBalance: '1000.00' },
    { id: 2, name: 'Synthetic Savings', moneyType: 'savings', openingBalance: '500.00' },
    { id: 3, name: 'Synthetic Broker', moneyType: 'investment', openingBalance: '0.00' },
  ].map(a => {
    const sum = transactions
      .filter(t => t.accountId === a.id && t.role !== 'splitChild')
      .reduce((total, t) => total.plus(toDecimal(t.amount)), toDecimal(0));
    return {
      ...a,
      relatedAccountId: null,
      currencyCode: 'GBP',
      reconstructedBalance: toDecimal(a.openingBalance).plus(sum).toFixed(2),
      closed: false,
      openDate: null,
      closeDate: null,
      comment: null,
    };
  });
  return {
    accounts,
    categories: [
      { id: 131, name: 'EXPENSE', parentId: null, level: 0, fullPath: 'EXPENSE', hidden: false, kind: 'expense' },
      { id: 200, name: 'Household', parentId: 131, level: 1, fullPath: 'EXPENSE : Household', hidden: false, kind: 'expense' },
    ],
    payees: [{ id: 50, name: 'Synthetic Grocer', parentId: null, hidden: false }],
    transactions,
  };
}

/** Every account's written balance is its opening plus the rows written into it. */
function expectBalancesAgreeWithRows(out: ReturnType<typeof transformMsMoneyExport>): void {
  for (const account of out.accounts) {
    const written = out.transactions
      .filter(t => t.accountId === account.id)
      .reduce((total, t) => total.plus(toDecimal(t.amount)), toDecimal(0));
    expect(toDecimal(account.balance).equals(toDecimal(account.openingBalance ?? 0).plus(written))).toBe(true);
  }
}

const PAST = row({ id: 1, accountId: 1, amount: '-10.00', payeeId: 50 });

describe('transformMsMoneyExport: rows dated after today', () => {
  it('leaves a post-dated row out, lists it, and keeps the balance to the rows written', () => {
    const out = transformMsMoneyExport(
      file([PAST, row({ id: 2, accountId: 1, date: LATER, amount: '-250.00', payeeId: 50, ref: '000123' })]),
      NOW
    );

    expect(out.transactions.map(t => t.id)).toEqual(['mny-txn-1']);
    expect(out.summary.transactions.imported).toBe(1);
    expect(out.summary.leftOutAfterToday).toEqual([
      { date: LATER, account: 'Synthetic Current', payee: 'Synthetic Grocer', amount: '-250.00', currency: 'GBP', reason: 'own-date' },
    ]);
    // Opening 1000, one row of -10 written: 990, not 740.
    expect(out.accounts.find(a => a.id === 'mny-acct-1')?.balance).toBe(990);
    // The opening balance is Money's own figure and absorbs nothing.
    expect(out.accounts.find(a => a.id === 'mny-acct-1')?.openingBalance).toBe(1000);
    expectBalancesAgreeWithRows(out);
  });

  it('keeps a row dated today', () => {
    const out = transformMsMoneyExport(file([row({ id: 3, accountId: 1, date: TODAY, amount: '-5.00' })]), NOW);
    expect(out.transactions).toHaveLength(1);
    expect(out.summary.leftOutAfterToday).toEqual([]);
  });

  it('leaves a post-dated transfer out with both legs, and no To/From category for it', () => {
    const out = transformMsMoneyExport(
      file([
        PAST,
        row({ id: 10, accountId: 1, date: LATER, amount: '-300.00', role: 'transfer', linkAccountId: 2, transferPairTxnId: 11 }),
        row({ id: 11, accountId: 2, date: LATER, amount: '300.00', role: 'transfer', linkAccountId: 1, transferPairTxnId: 10 }),
      ]),
      NOW
    );

    expect(out.transactions.map(t => t.id)).toEqual(['mny-txn-1']);
    expect(out.summary.leftOutAfterToday.map(r => [r.account, r.amount, r.reason])).toEqual([
      ['Synthetic Current', '-300.00', 'own-date'],
      ['Synthetic Savings', '300.00', 'own-date'],
    ]);
    expect(out.categories.some(c => c.isTransferCategory)).toBe(false);
    expect(out.summary.transactions.transfers).toBe(0);
    expectBalancesAgreeWithRows(out);
  });

  it('leaves out BOTH legs of a transfer whose other leg is dated after today, marking the past one', () => {
    const out = transformMsMoneyExport(
      file([
        PAST,
        row({ id: 20, accountId: 1, date: '2026-12-01', amount: '-75.00', role: 'transfer', linkAccountId: 2, transferPairTxnId: 21 }),
        row({ id: 21, accountId: 2, date: LATER, amount: '75.00', role: 'transfer', linkAccountId: 1, transferPairTxnId: 20 }),
      ]),
      NOW
    );

    // No half a transfer: nothing written links to a row that is not there.
    expect(out.transactions.map(t => t.id)).toEqual(['mny-txn-1']);
    expect(out.transactions.every(t => t.linkedTransferId === undefined)).toBe(true);
    expect(out.summary.leftOutAfterToday.map(r => [r.date, r.reason])).toEqual([
      ['2026-12-01', 'joined'],
      [LATER, 'own-date'],
    ]);
    expectBalancesAgreeWithRows(out);
  });

  it('leaves a post-dated split out with all its lines, and a transfer line takes its far side too', () => {
    const out = transformMsMoneyExport(
      file([
        PAST,
        row({ id: 30, accountId: 1, date: LATER, amount: '-100.00', payeeId: 50, role: 'splitParent' }),
        row({ id: 31, accountId: 1, date: LATER, amount: '-60.00', categoryId: 200, role: 'splitChild', splitParentId: 30 }),
        // A line that is itself a transfer to savings, whose far side is a
        // top-level row in savings dated... today. It is joined, so it goes.
        row({ id: 32, accountId: 1, date: LATER, amount: '-40.00', role: 'splitChild', splitParentId: 30, isTransferLine: true, linkAccountId: 2, transferPairTxnId: 33 }),
        row({ id: 33, accountId: 2, date: TODAY, amount: '40.00', role: 'transfer', linkAccountId: 1, transferPairTxnId: 32 }),
      ]),
      NOW
    );

    expect(out.transactions.map(t => t.id)).toEqual(['mny-txn-1']);
    expect(out.transactionSplits).toEqual([]);
    expect(out.summary.transactions.splitTransactions).toBe(0);
    expect(out.summary.leftOutAfterToday.map(r => [r.account, r.amount, r.reason])).toEqual([
      ['Synthetic Savings', '40.00', 'joined'],
      ['Synthetic Current', '-100.00', 'own-date'],
    ]);
    expectBalancesAgreeWithRows(out);
  });

  it('leaves a post-dated trade out with its cash leg, and lists both', () => {
    // In the migration a trade is a register row in the investment account,
    // joined by Money's transfer link to the cash that paid for it.
    const out = transformMsMoneyExport(
      file([
        PAST,
        row({ id: 40, accountId: 3, date: LATER, amount: '1500.00', memo: 'Buy Synthetic Fund', role: 'transfer', linkAccountId: 1, transferPairTxnId: 41 }),
        row({ id: 41, accountId: 1, date: LATER, amount: '-1500.00', memo: 'Buy Synthetic Fund', role: 'transfer', linkAccountId: 3, transferPairTxnId: 40 }),
      ]),
      NOW
    );

    expect(out.transactions.map(t => t.id)).toEqual(['mny-txn-1']);
    expect(out.summary.leftOutAfterToday.map(r => [r.account, r.payee, r.amount])).toEqual([
      ['Synthetic Broker', 'Buy Synthetic Fund', '1500.00'],
      ['Synthetic Current', 'Buy Synthetic Fund', '-1500.00'],
    ]);
    expect(out.accounts.find(a => a.id === 'mny-acct-3')?.balance).toBe(0);
    expectBalancesAgreeWithRows(out);
  });

  it('dates an opening balance from the rows written, not from one left out', () => {
    const out = transformMsMoneyExport(
      file([
        row({ id: 50, accountId: 2, date: LATER, amount: '20.00' }),
        row({ id: 51, accountId: 2, date: '2026-06-01', amount: '20.00' }),
      ]),
      NOW
    );
    expect(out.accounts.find(a => a.id === 'mny-acct-2')?.openingBalanceDate?.toISOString().slice(0, 10)).toBe('2026-06-01');
  });
});
