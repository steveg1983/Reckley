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

/**
 * Nothing written refers to a row that was not: every transfer link, split-leg
 * pin and split line's link names a row in the output, and every kept split's
 * lines still sum to its parent.
 */
function expectNothingWrittenPointsAtARowLeftOut(out: ReturnType<typeof transformMsMoneyExport>): void {
  const ids = new Set(out.transactions.map(t => t.id));
  const lineIds = new Set(out.transactionSplits.map(l => l.id));
  for (const t of out.transactions) {
    if (t.linkedTransferId !== undefined) expect(ids.has(t.linkedTransferId)).toBe(true);
    if (t.linkedTransferSplitId !== undefined) expect(lineIds.has(t.linkedTransferSplitId)).toBe(true);
  }
  for (const line of out.transactionSplits) {
    expect(ids.has(line.transactionId)).toBe(true);
    if (line.linkedTransferId !== undefined) expect(ids.has(line.linkedTransferId)).toBe(true);
  }
  for (const parent of out.transactions.filter(t => t.isSplit === true)) {
    const sum = out.transactionSplits
      .filter(l => l.transactionId === parent.id)
      .reduce((total, l) => total.plus(toDecimal(l.amount)), toDecimal(0));
    expect(sum.equals(toDecimal(parent.amount))).toBe(true);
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
    expect(out.summary.leftOutAfterToday.map(r => [r.account, r.amount, r.reason, r.otherSideImportedIn])).toEqual([
      ['Synthetic Current', '-300.00', 'own-date', undefined],
      ['Synthetic Savings', '300.00', 'own-date', undefined],
    ]);
    expect(out.categories.some(c => c.isTransferCategory)).toBe(false);
    expect(out.summary.transactions.transfers).toBe(0);
    expectBalancesAgreeWithRows(out);
    expectNothingWrittenPointsAtARowLeftOut(out);
  });

  it('keeps the past side of a transfer whose other side is dated after today, one-sided (owner, 2 Dec 2026)', () => {
    const out = transformMsMoneyExport(
      file([
        PAST,
        row({ id: 20, accountId: 1, date: '2026-12-01', amount: '-75.00', role: 'transfer', linkAccountId: 2, transferPairTxnId: 21 }),
        row({ id: 21, accountId: 2, date: LATER, amount: '75.00', role: 'transfer', linkAccountId: 1, transferPairTxnId: 20 }),
      ]),
      NOW
    );

    // The money that has moved is in the ledger, as the shape every imported
    // one-sided leg has: a transfer, filed under the other account's To/From,
    // naming that account, linked to nothing.
    const kept = out.transactions.find(t => t.id === 'mny-txn-20');
    expect(kept).toMatchObject({
      type: 'transfer',
      amount: -75,
      category: 'mny-tofrom-2',
      transferAccountId: 'mny-acct-2',
    });
    expect(kept?.linkedTransferId).toBeUndefined();
    expect(kept?.linkedTransferSplitId).toBeUndefined();
    expect(out.categories.find(c => c.id === 'mny-tofrom-2')).toMatchObject({ isTransferCategory: true, accountId: 'mny-acct-2' });

    // Only the later side is left out, and it says where its other half went.
    expect(out.summary.leftOutAfterToday).toEqual([
      expect.objectContaining({ date: LATER, account: 'Synthetic Savings', amount: '75.00', reason: 'own-date', otherSideImportedIn: 'Synthetic Current' }),
    ]);
    expect(out.accounts.find(a => a.id === 'mny-acct-1')?.balance).toBe(915);
    expect(out.accounts.find(a => a.id === 'mny-acct-2')?.balance).toBe(500);
    expectBalancesAgreeWithRows(out);
    expectNothingWrittenPointsAtARowLeftOut(out);
  });

  it('leaves a post-dated split out whole, and keeps the past row its transfer line pairs with, one-sided', () => {
    const out = transformMsMoneyExport(
      file([
        PAST,
        row({ id: 30, accountId: 1, date: LATER, amount: '-100.00', payeeId: 50, role: 'splitParent' }),
        row({ id: 31, accountId: 1, date: LATER, amount: '-60.00', categoryId: 200, role: 'splitChild', splitParentId: 30 }),
        // A line that is itself a transfer to savings, whose far side is a
        // top-level row in savings dated today: that row has happened.
        row({ id: 32, accountId: 1, date: LATER, amount: '-40.00', role: 'splitChild', splitParentId: 30, isTransferLine: true, linkAccountId: 2, transferPairTxnId: 33 }),
        row({ id: 33, accountId: 2, date: TODAY, amount: '40.00', role: 'transfer', linkAccountId: 1, transferPairTxnId: 32 }),
      ]),
      NOW
    );

    expect(out.transactions.map(t => t.id)).toEqual(['mny-txn-1', 'mny-txn-33']);
    expect(out.transactionSplits).toEqual([]);
    expect(out.summary.transactions.splitTransactions).toBe(0);
    const kept = out.transactions.find(t => t.id === 'mny-txn-33');
    expect(kept).toMatchObject({ type: 'transfer', category: 'mny-tofrom-1', transferAccountId: 'mny-acct-1' });
    expect(kept?.linkedTransferId).toBeUndefined();
    expect(kept?.linkedTransferSplitId).toBeUndefined();
    expect(out.summary.leftOutAfterToday).toEqual([
      expect.objectContaining({ account: 'Synthetic Current', amount: '-100.00', reason: 'own-date', otherSideImportedIn: 'Synthetic Savings' }),
    ]);
    expectBalancesAgreeWithRows(out);
    expectNothingWrittenPointsAtARowLeftOut(out);
  });

  it('keeps a past split whose transfer line pairs with a later row, the line one-sided and the split still whole', () => {
    const out = transformMsMoneyExport(
      file([
        PAST,
        row({ id: 60, accountId: 1, date: '2026-11-20', amount: '-100.00', payeeId: 50, role: 'splitParent' }),
        row({ id: 61, accountId: 1, date: '2026-11-20', amount: '-60.00', categoryId: 200, role: 'splitChild', splitParentId: 60 }),
        row({ id: 62, accountId: 1, date: '2026-11-20', amount: '-40.00', role: 'splitChild', splitParentId: 60, isTransferLine: true, linkAccountId: 2, transferPairTxnId: 63 }),
        row({ id: 63, accountId: 2, date: LATER, amount: '40.00', role: 'transfer', linkAccountId: 1, transferPairTxnId: 62 }),
      ]),
      NOW
    );

    expect(out.transactions.map(t => t.id)).toEqual(['mny-txn-1', 'mny-txn-60']);
    const lines = out.transactionSplits.filter(l => l.transactionId === 'mny-txn-60');
    expect(lines.map(l => [l.category, l.amount])).toEqual([
      ['mny-cat-200', -60],
      ['mny-tofrom-2', -40],
    ]);
    // The transfer line stays a transfer line: the app's unmatched split leg,
    // filed under the other account's To/From, naming that account, linked to
    // nothing. The Transfer Links sweep offers it a match once the other side
    // is in the register.
    expect(lines[1].linkedTransferId).toBeUndefined();
    expect(lines[1].transferAccountId).toBe('mny-acct-2');
    expect(out.summary.leftOutAfterToday).toEqual([
      expect.objectContaining({ account: 'Synthetic Savings', amount: '40.00', reason: 'own-date', otherSideImportedIn: 'Synthetic Current' }),
    ]);
    expectBalancesAgreeWithRows(out);
    expectNothingWrittenPointsAtARowLeftOut(out);
  });

  it('leaves a trade out with its cash leg when either half is dated after today', () => {
    // In the migration a trade is a register row in the investment account,
    // carrying its security, joined by Money's transfer link to the cash that
    // paid for it. One event: holdings cannot hold half a trade.
    const out = transformMsMoneyExport(
      file([
        PAST,
        row({ id: 40, accountId: 3, date: LATER, amount: '1500.00', memo: 'Buy Synthetic Fund', role: 'transfer', linkAccountId: 1, transferPairTxnId: 41, securityId: 7 }),
        row({ id: 41, accountId: 1, date: '2026-12-01', amount: '-1500.00', memo: 'Buy Synthetic Fund', role: 'transfer', linkAccountId: 3, transferPairTxnId: 40 }),
      ]),
      NOW
    );

    expect(out.transactions.map(t => t.id)).toEqual(['mny-txn-1']);
    expect(out.summary.leftOutAfterToday.map(r => [r.account, r.payee, r.amount, r.reason])).toEqual([
      ['Synthetic Current', 'Buy Synthetic Fund', '-1500.00', 'joined'],
      ['Synthetic Broker', 'Buy Synthetic Fund', '1500.00', 'own-date'],
    ]);
    expect(out.accounts.find(a => a.id === 'mny-acct-3')?.balance).toBe(0);
    expectBalancesAgreeWithRows(out);
    expectNothingWrittenPointsAtARowLeftOut(out);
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
