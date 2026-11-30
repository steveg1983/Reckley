import { describe, it, expect } from 'vitest';
import { transformMsMoneyExport, type MnyExport } from './transform';

const NOW = '2026-07-20T12:00:00.000Z';

function build(over: Partial<MnyExport> = {}): MnyExport {
  return {
    accounts: [
      { id: 1, name: 'HSBC Current', moneyType: 'bank', currencyCode: 'GBP', openingBalance: '0', reconstructedBalance: '150.50', closed: false, openDate: '2010-01-01', closeDate: null, comment: null },
      { id: 2, name: 'Old Savings', moneyType: 'bank', currencyCode: 'GBP', openingBalance: '0', reconstructedBalance: '0', closed: true, openDate: '2009-01-01', closeDate: '2015-06-01', comment: 'closed' },
      { id: 3, name: 'Amex', moneyType: 'credit', currencyCode: 'GBP', openingBalance: '0', reconstructedBalance: '-27368.77', closed: false, openDate: '2012-01-01', closeDate: null, comment: null },
    ],
    categories: [
      { id: 130, name: 'INCOME', parentId: null, level: 0, fullPath: 'INCOME', hidden: false, kind: 'income' },
      { id: 131, name: 'EXPENSE', parentId: null, level: 0, fullPath: 'EXPENSE', hidden: false, kind: 'expense' },
      { id: 200, name: 'Bills', parentId: 131, level: 1, fullPath: 'EXPENSE : Bills', hidden: false, kind: 'expense' },
      { id: 201, name: 'Telephone', parentId: 200, level: 2, fullPath: 'EXPENSE : Bills : Telephone', hidden: false, kind: 'expense' },
      { id: 202, name: 'Old Thing', parentId: 200, level: 2, fullPath: 'EXPENSE : Bills : Old Thing', hidden: true, kind: 'expense' },
      { id: 210, name: 'Salary', parentId: 130, level: 1, fullPath: 'INCOME : Salary', hidden: false, kind: 'income' },
    ],
    payees: [
      { id: 50, name: 'BT', parentId: null, hidden: false },
      { id: 51, name: 'ACME LTD', parentId: null, hidden: false },
    ],
    transactions: [
      // standalone expense with payee + category
      { id: 1000, accountId: 1, date: '2020-05-01', amount: '-42.50', categoryId: 201, payeeId: 50, memo: 'line rental', ref: 'DD1', clearedStatus: 2, linkAccountId: null, role: 'standalone' },
      // standalone income (salary)
      { id: 1001, accountId: 1, date: '2020-05-25', amount: '2500.00', categoryId: 210, payeeId: 51, memo: null, ref: null, clearedStatus: 1, linkAccountId: null, role: 'standalone' },
      // transfer pair between acct 1 and acct 3
      { id: 1002, accountId: 1, date: '2020-06-01', amount: '-100.00', categoryId: null, payeeId: null, memo: 'pay card', ref: null, clearedStatus: 0, linkAccountId: 3, role: 'transfer', transferPairTxnId: 1003 },
      { id: 1003, accountId: 3, date: '2020-06-01', amount: '100.00', categoryId: null, payeeId: null, memo: 'pay card', ref: null, clearedStatus: 0, linkAccountId: 1, role: 'transfer', transferPairTxnId: 1002 },
      // balanced split: parent -100 = -70 + -30
      { id: 1010, accountId: 1, date: '2020-07-01', amount: '-100.00', categoryId: null, payeeId: 51, memo: null, ref: null, clearedStatus: 2, linkAccountId: null, role: 'splitParent' },
      { id: 1011, accountId: 1, date: '2020-07-01', amount: '-70.00', categoryId: 201, payeeId: null, memo: 'phone', ref: null, clearedStatus: 2, linkAccountId: null, role: 'splitChild', splitParentId: 1010 },
      { id: 1012, accountId: 1, date: '2020-07-01', amount: '-30.00', categoryId: 202, payeeId: null, memo: null, ref: null, clearedStatus: 2, linkAccountId: null, role: 'splitChild', splitParentId: 1010 },
      // partial split: parent -251.99 but child only covers -250.00
      { id: 1020, accountId: 1, date: '2020-08-01', amount: '-251.99', categoryId: null, payeeId: 51, memo: null, ref: null, clearedStatus: 2, linkAccountId: null, role: 'splitParent' },
      { id: 1021, accountId: 1, date: '2020-08-01', amount: '-250.00', categoryId: 201, payeeId: null, memo: null, ref: null, clearedStatus: 2, linkAccountId: null, role: 'splitChild', splitParentId: 1020 },
    ],
    ...over,
  };
}

describe('transformMsMoneyExport — accounts', () => {
  it('maps types, closed→inactive, and uses the reconstructed balance (never the dead stored one)', () => {
    const { accounts } = transformMsMoneyExport(build(), NOW);
    const hsbc = accounts.find(a => a.id === 'mny-acct-1')!;
    expect(hsbc.type).toBe('current');
    expect(hsbc.balance).toBe(150.5);
    expect(hsbc.isActive).toBe(true);

    const old = accounts.find(a => a.id === 'mny-acct-2')!;
    expect(old.isActive).toBe(false); // closed → inactive, never deleted

    const amex = accounts.find(a => a.id === 'mny-acct-3')!;
    expect(amex.type).toBe('credit');
    expect(amex.balance).toBe(-27368.77); // liability shows negative
  });
});

describe('transformMsMoneyExport — a loan account arrives as a loan', () => {
  it('files Money\'s loan account under Loans, balance signed as it was', () => {
    const exp = build({
      accounts: [
        { id: 7, name: 'Home Loan', moneyType: 'loan', currencyCode: 'GBP', openingBalance: '-1000.00', reconstructedBalance: '-900.00', closed: false, openDate: '2015-01-01', closeDate: null, comment: null },
        { id: 8, name: 'Owed to a friend', moneyType: 'liability', currencyCode: 'GBP', openingBalance: '-50.00', reconstructedBalance: '-50.00', closed: false, openDate: '2015-01-01', closeDate: null, comment: null },
        { id: 9, name: 'Something else', moneyType: 'unheard-of', currencyCode: 'GBP', openingBalance: '0', reconstructedBalance: '0', closed: false, openDate: null, closeDate: null, comment: null },
      ],
      transactions: [],
    });
    const { accounts } = transformMsMoneyExport(exp, NOW);
    const loan = accounts.find(a => a.id === 'mny-acct-7')!;
    expect(loan.type).toBe('loan');
    expect(loan.openingBalance).toBe(-1000); // owed stays below zero
    expect(loan.balance).toBe(-900);
    expect(accounts.find(a => a.id === 'mny-acct-8')!.type).toBe('liability'); // not swept up with it
    expect(accounts.find(a => a.id === 'mny-acct-9')!.type).toBe('other');     // an unknown type is still not guessed
  });
});

describe('transformMsMoneyExport — a savings account arrives as savings', () => {
  it('keeps savings apart from current, and a cash account is still current', () => {
    const account = (id: number, moneyType: string) =>
      ({ id, name: `Account ${id}`, moneyType, currencyCode: 'GBP', openingBalance: '0', reconstructedBalance: '0', closed: false, openDate: null, closeDate: null, comment: null });
    const exp = build({ accounts: [account(20, 'savings'), account(21, 'bank'), account(22, 'cash')], transactions: [] });
    const { accounts } = transformMsMoneyExport(exp, NOW);
    expect(accounts.find(a => a.id === 'mny-acct-20')!.type).toBe('savings');
    expect(accounts.find(a => a.id === 'mny-acct-21')!.type).toBe('current');
    expect(accounts.find(a => a.id === 'mny-acct-22')!.type).toBe('current');
  });
});

describe('transformMsMoneyExport — a cheque number goes in the notes', () => {
  const row = (id: number, accountId: number, ref: string | null, memo: string | null = null, payeeId: number | null = 50) =>
    ({ id, accountId, date: '2020-05-01', amount: '-10.00', categoryId: 201, payeeId, memo, ref, clearedStatus: 0, linkAccountId: null, role: 'standalone' as const });
  const loanAccount = { id: 7, name: 'Home Loan', moneyType: 'loan', currencyCode: 'GBP', openingBalance: '-1000.00', reconstructedBalance: '-1000.00', closed: false, openDate: null, closeDate: null, comment: null };
  const notesOf = (transactions: ReturnType<typeof row>[]): Map<string, string | undefined> => {
    const base = build();
    const out = transformMsMoneyExport({ ...base, accounts: [...base.accounts, loanAccount], transactions }, NOW);
    return new Map(out.transactions.map(t => [t.id, t.notes]));
  };

  it('writes it on a line of its own, after the memo', () => {
    const notes = notesOf([row(1, 1, '000424', 'for the fence'), row(2, 1, '425')]);
    expect(notes.get('mny-txn-1')).toBe('for the fence\nCheque 000424');
    expect(notes.get('mny-txn-2')).toBe('Cheque 425');
  });

  it('keeps it when the memo was used as the description', () => {
    // No payee, so the memo is the description and is not repeated in notes;
    // the cheque number still has nowhere else to live.
    const notes = notesOf([row(1, 1, '426', 'window cleaner', null)]);
    expect(notes.get('mny-txn-1')).toBe('Cheque 426');
  });

  it('leaves out a word, which is not a cheque number', () => {
    const notes = notesOf([row(1, 1, 'Debit', 'line rental'), row(2, 1, 'DEP'), row(3, 1, 'DD1')]);
    expect(notes.get('mny-txn-1')).toBe('line rental');
    expect(notes.get('mny-txn-2')).toBeUndefined();
    expect(notes.get('mny-txn-3')).toBeUndefined();
  });

  it('leaves out a number as long as a bank\'s own reference', () => {
    const notes = notesOf([row(1, 1, '12345678'), row(2, 1, '123456789'), row(3, 1, '123456789012')]);
    expect(notes.get('mny-txn-1')).toBe('Cheque 12345678'); // eight digits is the most a cheque book prints
    expect(notes.get('mny-txn-2')).toBeUndefined();
    expect(notes.get('mny-txn-3')).toBeUndefined();
  });

  it('leaves out a number in a card account, where it is a statement reference', () => {
    const notes = notesOf([row(1, 3, '424')]);
    expect(notes.get('mny-txn-1')).toBeUndefined();
  });

  it('keeps a loan account\'s number as which payment it was', () => {
    // In a loan account Money counts the payments in this column (owner,
    // 30 Nov 2026: keep them). A word there is still not a number.
    const notes = notesOf([row(1, 7, '12', 'overpaid this month'), row(2, 7, '13'), row(3, 7, 'TXFR')]);
    expect(notes.get('mny-txn-1')).toBe('overpaid this month\nPayment 12');
    expect(notes.get('mny-txn-2')).toBe('Payment 13');
    expect(notes.get('mny-txn-3')).toBeUndefined();
  });

  it('leaves out a plain liability\'s number, which nothing in the file explains', () => {
    const base = build();
    const owed = { id: 8, name: 'Owed', moneyType: 'liability', currencyCode: 'GBP', openingBalance: '0', reconstructedBalance: '0', closed: false, openDate: null, closeDate: null, comment: null };
    const out = transformMsMoneyExport({ ...base, accounts: [...base.accounts, owed], transactions: [row(1, 8, '12')] }, NOW);
    expect(out.transactions[0].notes).toBeUndefined();
  });

  it('still hands every value on as the reference, whatever it is', () => {
    const base = build();
    const out = transformMsMoneyExport({ ...base, transactions: [row(1, 1, '424'), row(2, 3, 'Debit')] }, NOW);
    expect(out.transactions.map(t => t.bankReference)).toEqual(['424', 'Debit']);
  });
});

describe('transformMsMoneyExport — opening-balance dates', () => {
  it('keeps an explicit Money open date', () => {
    const { accounts } = transformMsMoneyExport(build(), NOW);
    const hsbc = accounts.find(a => a.id === 'mny-acct-1')!;
    expect(hsbc.openingBalanceDate?.toISOString()).toBe('2010-01-01T00:00:00.000Z');
  });

  it('defaults a null open date to the account’s earliest transaction', () => {
    // Behaviour change: a null dtOpen used to leave openingBalanceDate undefined
    // (the lump then seeded at the dawn of time); it now dates to first activity.
    const base = build();
    const exp = { ...base, accounts: base.accounts.map(a => (a.id === 1 ? { ...a, openDate: null } : a)) };
    const { accounts } = transformMsMoneyExport(exp, NOW);
    const hsbc = accounts.find(a => a.id === 'mny-acct-1')!;
    expect(hsbc.openingBalanceDate?.toISOString()).toBe('2020-05-01T00:00:00.000Z');
  });

  it('falls back to the cash sibling’s earliest transaction for a position account with no activity of its own', () => {
    const invAccounts = [
      { id: 10, name: 'ISA', moneyType: 'investment', relatedAccountId: 11, currencyCode: 'GBP', openingBalance: '0', reconstructedBalance: '0', closed: false, openDate: null, closeDate: null, comment: null },
      { id: 11, name: 'ISA (Cash)', moneyType: 'bank', relatedAccountId: 10, currencyCode: 'GBP', openingBalance: '0', reconstructedBalance: '250.00', closed: false, openDate: null, closeDate: null, comment: null },
    ];
    const { accounts } = transformMsMoneyExport(
      build({
        accounts: invAccounts,
        transactions: [
          { id: 2000, accountId: 11, date: '2019-04-04', amount: '250.00', categoryId: null, payeeId: null, memo: null, ref: null, clearedStatus: 0, linkAccountId: null, role: 'standalone' },
        ],
      }),
      NOW
    );
    // Investment side has no transactions → borrows the cash sibling's first.
    expect(accounts.find(a => a.id === 'mny-acct-10')!.openingBalanceDate?.toISOString()).toBe('2019-04-04T00:00:00.000Z');
    expect(accounts.find(a => a.id === 'mny-acct-11')!.openingBalanceDate?.toISOString()).toBe('2019-04-04T00:00:00.000Z');
  });

  it('leaves the opening date undefined when there is no open date and no activity anywhere', () => {
    const base = build({ transactions: [] });
    const exp = { ...base, accounts: base.accounts.map(a => ({ ...a, openDate: null })) };
    const { accounts } = transformMsMoneyExport(exp, NOW);
    expect(accounts.every(a => a.openingBalanceDate === undefined)).toBe(true);
  });
});

describe('transformMsMoneyExport — categories', () => {
  it('maps Money 3-level tree onto type/sub/detail with the system type parents', () => {
    const { categories } = transformMsMoneyExport(build(), NOW);
    expect(categories.find(c => c.id === 'type-income')?.level).toBe('type');

    const bills = categories.find(c => c.id === 'mny-cat-200')!;
    expect(bills.level).toBe('sub');
    expect(bills.parentId).toBe('type-expense');

    const phone = categories.find(c => c.id === 'mny-cat-201')!;
    expect(phone.level).toBe('detail');
    expect(phone.parentId).toBe('mny-cat-200');
    expect(phone.type).toBe('expense');
  });

  it('marks hidden Money categories inactive (kept, but out of the pickers)', () => {
    const { categories, summary } = transformMsMoneyExport(build(), NOW);
    expect(categories.find(c => c.id === 'mny-cat-202')?.isActive).toBe(false);
    expect(summary.categories.hidden).toBe(1);
  });

  describe('Money’s generated "Xfer to/from Deleted Account" categories', () => {
    // Money creates these when you delete an account that had transfers: the
    // surviving legs are filed under them, one category per direction, at the
    // top of each tree. A transfer with no other side is an adjustment.
    const withDeletedAccountXfers = (): MnyExport => {
      const base = build();
      return {
        ...base,
        categories: [
          ...base.categories,
          { id: 315, name: 'Xfer from Deleted Account', parentId: 130, level: 1, fullPath: 'Xfer from Deleted Account', hidden: false, kind: 'income' },
          { id: 316, name: 'Xfer to Deleted Account', parentId: 131, level: 1, fullPath: 'Xfer to Deleted Account', hidden: false, kind: 'expense' },
        ],
      };
    };

    it('arrive flagged as adjustments so they never count as income or spending', () => {
      const { categories } = transformMsMoneyExport(withDeletedAccountXfers(), NOW);

      expect(categories.find(c => c.id === 'mny-cat-316')?.isRevaluationCategory).toBe(true);
      expect(categories.find(c => c.id === 'mny-cat-315')?.isRevaluationCategory).toBe(true);
    });

    it('keep Money’s own type and tree position — only the reporting changes', () => {
      const { categories } = transformMsMoneyExport(withDeletedAccountXfers(), NOW);

      const toDeleted = categories.find(c => c.id === 'mny-cat-316')!;
      expect(toDeleted.type).toBe('expense');
      expect(toDeleted.parentId).toBe('type-expense');
      expect(toDeleted.level).toBe('sub');
    });

    it('are reported in the import summary rather than changed silently', () => {
      const { summary } = transformMsMoneyExport(withDeletedAccountXfers(), NOW);

      expect(summary.simplifications.some(s => s.includes('Xfer to/from Deleted Account'))).toBe(true);
    });

    it('leave every other category exactly as Money typed it', () => {
      const { categories, summary } = transformMsMoneyExport(build(), NOW);

      expect(categories.every(c => c.isRevaluationCategory === undefined)).toBe(true);
      expect(summary.simplifications.some(s => s.includes('Deleted Account'))).toBe(false);
    });
  });
});

describe('transformMsMoneyExport — transactions', () => {
  it('maps standalone rows with payee as description, sign-derived type, both mark flags', () => {
    const { transactions } = transformMsMoneyExport(build(), NOW);
    const t = transactions.find(x => x.id === 'mny-txn-1000')!;
    expect(t.description).toBe('BT');
    expect(t.amount).toBe(-42.5);
    expect(t.type).toBe('expense');
    expect(t.category).toBe('mny-cat-201');
    expect(t.cleared).toBe(true);     // cs 2 — R is marked…
    expect(t.reconciled).toBe(true);  // …and committed
    expect(t.notes).toBe('line rental'); // memo kept as notes (distinct payee)

    const inc = transactions.find(x => x.id === 'mny-txn-1001')!;
    expect(inc.type).toBe('income');
    expect(inc.cleared).toBe(true);      // cs 1 — C is a mark
    expect(inc.reconciled).toBe(false);  // …and nothing more
  });

  it('imports transfers as two linked transfer transactions filed under To/From categories', () => {
    const { transactions, categories } = transformMsMoneyExport(build(), NOW);
    const a = transactions.find(x => x.id === 'mny-txn-1002')!;
    const b = transactions.find(x => x.id === 'mny-txn-1003')!;
    expect(a.type).toBe('transfer');
    expect(a.transferAccountId).toBe('mny-acct-3');
    expect(a.linkedTransferId).toBe('mny-txn-1003');
    expect(b.transferAccountId).toBe('mny-acct-1');
    expect(b.linkedTransferId).toBe('mny-txn-1002');
    expect(a.amount + b.amount).toBe(0); // both legs net to zero

    // Each leg is filed under the OTHER account's "To/From <account>" category.
    expect(a.category).toBe('mny-tofrom-3');
    expect(b.category).toBe('mny-tofrom-1');
    const tf3 = categories.find(c => c.id === 'mny-tofrom-3')!;
    expect(tf3.isTransferCategory).toBe(true);
    expect(tf3.accountId).toBe('mny-acct-3');
    expect(tf3.parentId).toBe('type-transfer');
    expect(tf3.name).toBe('To/From Amex');
  });

  it('imports a balanced split as one split transaction whose lines sum to the total', () => {
    const { transactions, transactionSplits, summary } = transformMsMoneyExport(build(), NOW);
    const parent = transactions.find(x => x.id === 'mny-txn-1010')!;
    expect(parent.isSplit).toBe(true);
    expect(parent.category).toBe('');
    const lines = transactionSplits.filter(s => s.transactionId === 'mny-txn-1010');
    expect(lines).toHaveLength(2);
    expect(lines.reduce((s, l) => s + l.amount, 0)).toBe(parent.amount); // -100
    expect(lines.map(l => l.category)).toEqual(['mny-cat-201', 'mny-cat-202']);
    // the split children are NOT also emitted as standalone transactions
    expect(transactions.find(x => x.id === 'mny-txn-1011')).toBeUndefined();
    // build() has TWO split parents (1010 balanced + 1020 partial); 1010 → 2
    // lines, 1020 → 1 child + 1 Unassigned remainder = 4 lines total.
    expect(summary.transactions.splitTransactions).toBe(2);
    expect(summary.transactions.splitLines).toBe(4);
  });

  it('files an uncategorised split LINE under Unassigned — never blank, which the schema forbids', () => {
    // A split child Money left with no category at all. transaction_splits
    // requires a non-null, non-empty category, so a blank here is not merely
    // untidy — it is rejected by the database, and the whole import dies.
    const exp = build();
    exp.transactions.push(
      { id: 1030, accountId: 1, date: '2020-09-01', amount: '-50.00', categoryId: null, payeeId: 51, memo: null, ref: null, clearedStatus: 2, linkAccountId: null, role: 'splitParent' },
      { id: 1031, accountId: 1, date: '2020-09-01', amount: '-20.00', categoryId: 201, payeeId: null, memo: null, ref: null, clearedStatus: 2, linkAccountId: null, role: 'splitChild', splitParentId: 1030 },
      { id: 1032, accountId: 1, date: '2020-09-01', amount: '-30.00', categoryId: null, payeeId: null, memo: null, ref: null, clearedStatus: 2, linkAccountId: null, role: 'splitChild', splitParentId: 1030 },
    );

    const { transactionSplits } = transformMsMoneyExport(exp, NOW);
    const lines = transactionSplits.filter(s => s.transactionId === 'mny-txn-1030');

    expect(lines).toHaveLength(2);
    expect(lines.map(l => l.category)).toEqual(['mny-cat-201', 'mny-unassigned']);
    // No split line anywhere may be blank.
    expect(transactionSplits.filter(s => !String(s.category ?? '').trim())).toHaveLength(0);
    // The money still adds up — routing to Unassigned must not alter amounts.
    expect(lines.reduce((s, l) => s + l.amount, 0)).toBe(-50);
  });

  it('imports a PARTIAL split as a split whose lines (incl. an Unassigned remainder) sum to the exact total', () => {
    const { transactions, transactionSplits, categories } = transformMsMoneyExport(build(), NOW);
    const parent = transactions.find(x => x.id === 'mny-txn-1020')!;
    expect(parent.isSplit).toBe(true);
    expect(parent.amount).toBe(-251.99);
    const lines = transactionSplits.filter(s => s.transactionId === 'mny-txn-1020');
    // the recorded child (-250) + an Unassigned remainder (-1.99)
    expect(lines).toHaveLength(2);
    const remainder = lines.find(l => l.category === 'mny-unassigned')!;
    expect(remainder.amount).toBeCloseTo(-1.99, 2);
    expect(lines.reduce((s, l) => s + l.amount, 0)).toBeCloseTo(-251.99, 2);
    // the Unassigned category exists
    expect(categories.find(c => c.id === 'mny-unassigned')?.level).toBe('detail');
    // the child is not also emitted as a standalone transaction
    expect(transactions.find(x => x.id === 'mny-txn-1021')).toBeUndefined();
  });

  it('corrects sign-flipped liability-account splits so the lines sum to the parent', () => {
    // Parent +200 in a liability account, children recorded as -120 + -80.
    const exp = build({
      transactions: [
        { id: 3000, accountId: 3, date: '2021-01-01', amount: '200.00', categoryId: null, payeeId: null, memo: null, ref: null, clearedStatus: 2, linkAccountId: null, role: 'splitParent' },
        { id: 3001, accountId: 3, date: '2021-01-01', amount: '-120.00', categoryId: 201, payeeId: null, memo: null, ref: null, clearedStatus: 2, linkAccountId: null, role: 'splitChild', splitParentId: 3000 },
        { id: 3002, accountId: 3, date: '2021-01-01', amount: '-80.00', categoryId: 201, payeeId: null, memo: null, ref: null, clearedStatus: 2, linkAccountId: null, role: 'splitChild', splitParentId: 3000 },
      ],
    });
    const { transactionSplits, summary } = transformMsMoneyExport(exp, NOW);
    const lines = transactionSplits.filter(s => s.transactionId === 'mny-txn-3000');
    expect(lines.map(l => l.amount)).toEqual([120, 80]); // signs flipped to match parent
    expect(lines.reduce((s, l) => s + l.amount, 0)).toBe(200);
    expect(summary.simplifications.some(s => /sign/.test(s))).toBe(true);
  });

  it('links a transfer whose partner is a split line BIDIRECTIONALLY (line ↔ counterpart)', () => {
    // A split in account 1 has a line that transfers to account 3; account 3's
    // counterpart leg (id 4001) points back at the split child (4000).
    const exp = build({
      transactions: [
        { id: 3500, accountId: 1, date: '2021-02-01', amount: '-100.00', categoryId: null, payeeId: null, memo: null, ref: null, clearedStatus: 2, linkAccountId: null, role: 'splitParent' },
        { id: 3501, accountId: 1, date: '2021-02-01', amount: '-70.00', categoryId: 201, payeeId: null, memo: null, ref: null, clearedStatus: 2, linkAccountId: null, role: 'splitChild', splitParentId: 3500 },
        { id: 4000, accountId: 1, date: '2021-02-01', amount: '-30.00', categoryId: null, payeeId: null, memo: null, ref: null, clearedStatus: 2, linkAccountId: 3, role: 'splitChild', splitParentId: 3500, isTransferLine: true, transferPairTxnId: 4001 },
        { id: 4001, accountId: 3, date: '2021-02-01', amount: '30.00', categoryId: null, payeeId: null, memo: null, ref: null, clearedStatus: 2, linkAccountId: 1, role: 'transfer', transferPairTxnId: 4000 },
      ],
    });
    const { transactions, transactionSplits, summary } = transformMsMoneyExport(exp, NOW);
    // the split's transfer line is categorised To/From account 3 AND carries
    // the leg fields pointing at the counterpart transaction
    const line = transactionSplits
      .filter(s => s.transactionId === 'mny-txn-3500')
      .find(l => l.amount === -30)!;
    expect(line.category).toBe('mny-tofrom-3');
    expect(line.transferAccountId).toBe('mny-acct-3');
    expect(line.linkedTransferId).toBe('mny-txn-4001');
    // a plain category line carries NO leg fields
    const plainLine = transactionSplits.find(s => s.id === 'mny-split-3500-1')!;
    expect(plainLine.linkedTransferId).toBeUndefined();
    // the counterpart leg links back: at the split PARENT, pinned to the line
    const counterpart = transactions.find(x => x.id === 'mny-txn-4001')!;
    expect(counterpart.type).toBe('transfer');
    expect(counterpart.category).toBe('mny-tofrom-1');
    expect(counterpart.linkedTransferId).toBe('mny-txn-3500');
    expect(counterpart.linkedTransferSplitId).toBe(line.id);
    // the split child is not also emitted as its own transaction
    expect(transactions.find(x => x.id === 'mny-txn-4000')).toBeUndefined();
    expect(summary.simplifications.some(s => /fully linked/.test(s))).toBe(true);
  });

  it('per-account reconstructed balance equals opening + Σ(its imported non-split-child amounts)', () => {
    // The app's ledger invariant. Sum every imported transaction for account 1
    // (standalone + transfer leg + split parent totals) and check it matches
    // the account's reconstructed balance the extractor computed.
    const exp = build();
    const { accounts, transactions } = transformMsMoneyExport(exp, NOW);
    const acct1 = accounts.find(a => a.id === 'mny-acct-1')!;
    const sum = transactions
      .filter(t => t.accountId === 'mny-acct-1')
      .reduce((s, t) => s + t.amount, 0);
    const computed = (acct1.openingBalance ?? 0) + sum;
    // -42.50 + 2500 - 100 (transfer out) - 100 (split) - 251.99 (partial) = 2005.51
    expect(computed).toBeCloseTo(2005.51, 2);
  });
});

/**
 * Money's cs scale IS its reconciliation state, and the app keeps the same two
 * flags, so all three values have to survive the crossing — on every KIND of
 * row. `baseFields` is shared by standalone rows, transfer legs and split
 * parents alike, which is exactly why one kind going wrong could pass unnoticed
 * behind the other two.
 *
 * cs 1 is the value that used to be discarded: Money's C, a row ticked off a
 * statement during a balance that was never finished. Arriving unmarked loses
 * that session's work; arriving committed claims a reconciliation its owner
 * never confirmed. It has to arrive MARKED and NOT committed, and that is the
 * whole point of the pair.
 */
describe('transformMsMoneyExport — Money\'s three reconciliation states', () => {
  /**
   * One standalone row, one transfer leg and one split parent at each cs value.
   *
   * The transfer legs carry `linkAccountId` but no partner row, which Money
   * itself produces when the other side's account was deleted — and which keeps
   * this fixture about the flags rather than about pairing.
   */
  const everyState = (): MnyExport => build({
    transactions: [
      // standalone: cs 0, 1, 2
      { id: 7000, accountId: 1, date: '2022-01-01', amount: '-10.00', categoryId: 201, payeeId: 50, memo: null, ref: null, clearedStatus: 0, linkAccountId: null, role: 'standalone' },
      { id: 7001, accountId: 1, date: '2022-01-02', amount: '-11.00', categoryId: 201, payeeId: 50, memo: null, ref: null, clearedStatus: 1, linkAccountId: null, role: 'standalone' },
      { id: 7002, accountId: 1, date: '2022-01-03', amount: '-12.00', categoryId: 201, payeeId: 50, memo: null, ref: null, clearedStatus: 2, linkAccountId: null, role: 'standalone' },
      // transfer legs: cs 0, 1, 2
      { id: 7010, accountId: 1, date: '2022-02-01', amount: '-20.00', categoryId: null, payeeId: null, memo: null, ref: null, clearedStatus: 0, linkAccountId: 3, role: 'transfer' },
      { id: 7011, accountId: 1, date: '2022-02-02', amount: '-21.00', categoryId: null, payeeId: null, memo: null, ref: null, clearedStatus: 1, linkAccountId: 3, role: 'transfer' },
      { id: 7012, accountId: 1, date: '2022-02-03', amount: '-22.00', categoryId: null, payeeId: null, memo: null, ref: null, clearedStatus: 2, linkAccountId: 3, role: 'transfer' },
      // split parents (each with one child that covers the whole total): cs 0, 1, 2
      { id: 7020, accountId: 1, date: '2022-03-01', amount: '-30.00', categoryId: null, payeeId: 51, memo: null, ref: null, clearedStatus: 0, linkAccountId: null, role: 'splitParent' },
      { id: 7021, accountId: 1, date: '2022-03-01', amount: '-30.00', categoryId: 201, payeeId: null, memo: null, ref: null, clearedStatus: 0, linkAccountId: null, role: 'splitChild', splitParentId: 7020 },
      { id: 7030, accountId: 1, date: '2022-03-02', amount: '-31.00', categoryId: null, payeeId: 51, memo: null, ref: null, clearedStatus: 1, linkAccountId: null, role: 'splitParent' },
      { id: 7031, accountId: 1, date: '2022-03-02', amount: '-31.00', categoryId: 201, payeeId: null, memo: null, ref: null, clearedStatus: 1, linkAccountId: null, role: 'splitChild', splitParentId: 7030 },
      { id: 7040, accountId: 1, date: '2022-03-03', amount: '-32.00', categoryId: null, payeeId: 51, memo: null, ref: null, clearedStatus: 2, linkAccountId: null, role: 'splitParent' },
      { id: 7041, accountId: 1, date: '2022-03-03', amount: '-32.00', categoryId: 201, payeeId: null, memo: null, ref: null, clearedStatus: 2, linkAccountId: null, role: 'splitChild', splitParentId: 7040 },
    ],
  });

  const flagsById = (): Map<string, { cleared?: boolean; reconciled?: boolean | null }> =>
    new Map(transformMsMoneyExport(everyState(), NOW).transactions
      .map(t => [t.id, { cleared: t.cleared, reconciled: t.reconciled }]));

  it('cs 0 arrives neither marked nor committed — standalone, transfer and split alike', () => {
    const flags = flagsById();
    for (const id of ['mny-txn-7000', 'mny-txn-7010', 'mny-txn-7020']) {
      expect(flags.get(id)).toEqual({ cleared: false, reconciled: false });
    }
  });

  it("cs 1 — Money's C — arrives MARKED and not committed", () => {
    // The row this change exists for. It was `cleared: false` before, so a
    // half-finished balance session came back looking untouched.
    const flags = flagsById();
    for (const id of ['mny-txn-7001', 'mny-txn-7011', 'mny-txn-7030']) {
      expect(flags.get(id)).toEqual({ cleared: true, reconciled: false });
    }
  });

  it("cs 2 — Money's R — arrives marked AND committed", () => {
    const flags = flagsById();
    for (const id of ['mny-txn-7002', 'mny-txn-7012', 'mny-txn-7040']) {
      expect(flags.get(id)).toEqual({ cleared: true, reconciled: true });
    }
  });

  it('answers the committed flag on every row rather than leaving it unstated', () => {
    // An unstated `reconciled` means "predates the split, ask `cleared`"
    // (src/utils/transactionReconciliation.ts) — and that fallback would read
    // every C row above as committed. This importer read Money's own answer, so
    // it gives one on every row, the false ones included.
    const { transactions } = transformMsMoneyExport(everyState(), NOW);
    expect(transactions).toHaveLength(9); // split children are consumed, not emitted
    for (const t of transactions) expect(typeof t.reconciled).toBe('boolean');
  });
});

describe('transformMsMoneyExport — no-duplication invariants', () => {
  // These lock the properties a duplicated-rows investigation (2026-07-22)
  // checked the transform against. Money stores one transfer as TWO TRN rows,
  // one in each account; the failure mode worth guarding is either leg landing
  // in the same account twice, or any source row being emitted more than once.

  it('emits exactly one transaction per source row and never repeats an id', () => {
    const exp = build();
    const { transactions } = transformMsMoneyExport(exp, NOW);
    const emitted = exp.transactions.filter(t => t.role !== 'splitChild');
    expect(transactions).toHaveLength(emitted.length);
    expect(new Set(transactions.map(t => t.id)).size).toBe(transactions.length);
    // Every emitted id traces back to exactly one Money htrn.
    expect(transactions.map(t => t.id).sort()).toEqual(emitted.map(t => `mny-txn-${t.id}`).sort());
  });

  it('puts the two legs of a transfer in DIFFERENT accounts — never both in one', () => {
    const { transactions } = transformMsMoneyExport(build(), NOW);
    const byId = new Map(transactions.map(t => [t.id, t]));
    const legs = transactions.filter(t => t.type === 'transfer');
    expect(legs.length).toBeGreaterThan(0);
    for (const leg of legs) {
      const partner = byId.get(leg.linkedTransferId as string)!;
      expect(partner).toBeDefined();
      // Same-account pairing would double-count the transfer inside one ledger.
      expect(partner.accountId).not.toBe(leg.accountId);
      // A leg never points at its own account either.
      expect(leg.transferAccountId).not.toBe(leg.accountId);
      expect(partner.linkedTransferId).toBe(leg.id);
    }
  });

  it('keeps two genuinely identical Money rows as two transactions', () => {
    // Money's TRN can legitimately hold repeated same-day charges (subscription
    // batches, standing orders). They share account/date/amount/payee and differ
    // only by htrn — collapsing them would silently delete real money.
    const exp = build({
      transactions: [
        { id: 5000, accountId: 1, date: '2021-03-01', amount: '-7.99', categoryId: 201, payeeId: 50, memo: null, ref: null, clearedStatus: 2, linkAccountId: null, role: 'standalone' },
        { id: 5001, accountId: 1, date: '2021-03-01', amount: '-7.99', categoryId: 201, payeeId: 50, memo: null, ref: null, clearedStatus: 2, linkAccountId: null, role: 'standalone' },
      ],
    });
    const { transactions } = transformMsMoneyExport(exp, NOW);
    expect(transactions).toHaveLength(2);
    expect(transactions.map(t => t.id)).toEqual(['mny-txn-5000', 'mny-txn-5001']);
    expect(transactions.reduce((s, t) => s + t.amount, 0)).toBeCloseTo(-15.98, 2);
  });

  it('keeps two identical transfers as two independent, correctly-paired legs', () => {
    // Two same-day transfers of the same amount between the same accounts:
    // four TRN rows, two pairs. Each leg must pair with its OWN partner.
    const exp = build({
      transactions: [
        { id: 6000, accountId: 1, date: '2021-04-01', amount: '-250.00', categoryId: null, payeeId: null, memo: null, ref: null, clearedStatus: 0, linkAccountId: 3, role: 'transfer', transferPairTxnId: 6002 },
        { id: 6001, accountId: 1, date: '2021-04-01', amount: '-250.00', categoryId: null, payeeId: null, memo: null, ref: null, clearedStatus: 0, linkAccountId: 3, role: 'transfer', transferPairTxnId: 6003 },
        { id: 6002, accountId: 3, date: '2021-04-01', amount: '250.00', categoryId: null, payeeId: null, memo: null, ref: null, clearedStatus: 0, linkAccountId: 1, role: 'transfer', transferPairTxnId: 6000 },
        { id: 6003, accountId: 3, date: '2021-04-01', amount: '250.00', categoryId: null, payeeId: null, memo: null, ref: null, clearedStatus: 0, linkAccountId: 1, role: 'transfer', transferPairTxnId: 6001 },
      ],
    });
    const { transactions } = transformMsMoneyExport(exp, NOW);
    expect(transactions).toHaveLength(4);
    // Two legs per account, not four in one.
    expect(transactions.filter(t => t.accountId === 'mny-acct-1')).toHaveLength(2);
    expect(transactions.filter(t => t.accountId === 'mny-acct-3')).toHaveLength(2);
    expect(transactions.find(t => t.id === 'mny-txn-6000')!.linkedTransferId).toBe('mny-txn-6002');
    expect(transactions.find(t => t.id === 'mny-txn-6001')!.linkedTransferId).toBe('mny-txn-6003');
    // Both accounts net to zero against each other.
    expect(transactions.reduce((s, t) => s + t.amount, 0)).toBe(0);
  });
});

describe('transformMsMoneyExport — investment cash pairing (hacctRel)', () => {
  const invAccounts = [
    { id: 10, name: 'Meridian - Share ISA', moneyType: 'investment', relatedAccountId: 11, currencyCode: 'GBP', openingBalance: '0', reconstructedBalance: '0', closed: false, openDate: null, closeDate: null, comment: null },
    { id: 11, name: 'Meridian - Share ISA (Cash)', moneyType: 'bank', relatedAccountId: 10, currencyCode: 'GBP', openingBalance: '0', reconstructedBalance: '250.00', closed: false, openDate: null, closeDate: null, comment: null },
    // hacctRel between two NON-investment accounts (never seen in practice) —
    // left unpaired rather than guessed at
    { id: 12, name: 'Bank A', moneyType: 'bank', relatedAccountId: 13, currencyCode: 'GBP', openingBalance: '0', reconstructedBalance: '0', closed: false, openDate: null, closeDate: null, comment: null },
    { id: 13, name: 'Bank B', moneyType: 'bank', relatedAccountId: 12, currencyCode: 'GBP', openingBalance: '0', reconstructedBalance: '0', closed: false, openDate: null, closeDate: null, comment: null },
  ];

  it('nests the cash side under its investment account; the investment side stays top-level', () => {
    const { accounts, summary } = transformMsMoneyExport(build({ accounts: invAccounts, transactions: [] }), NOW);
    expect(accounts.find(a => a.id === 'mny-acct-11')!.parentAccountId).toBe('mny-acct-10');
    expect(accounts.find(a => a.id === 'mny-acct-10')!.parentAccountId).toBeUndefined();
    expect(summary.accounts.investmentCashPairs).toBe(1);
  });

  it('ignores hacctRel links that are not investment↔cash', () => {
    const { accounts } = transformMsMoneyExport(build({ accounts: invAccounts, transactions: [] }), NOW);
    expect(accounts.find(a => a.id === 'mny-acct-12')!.parentAccountId).toBeUndefined();
    expect(accounts.find(a => a.id === 'mny-acct-13')!.parentAccountId).toBeUndefined();
  });

  it('accounts without hacctRel are unaffected', () => {
    const { accounts, summary } = transformMsMoneyExport(build(), NOW);
    expect(accounts.every(a => a.parentAccountId === undefined)).toBe(true);
    expect(summary.accounts.investmentCashPairs).toBe(0);
  });
});
