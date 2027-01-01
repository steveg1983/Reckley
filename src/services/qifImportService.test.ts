/**
 * QIFImportService Tests
 * Tests for QIF (Quicken Interchange Format) file parsing and import
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { qifImportService } from './qifImportService';
import { smartCategorizationService } from './smartCategorizationService';
import type { Transaction, Category } from '../types';

// Mock smartCategorizationService
vi.mock('./smartCategorizationService', () => ({
  smartCategorizationService: {
    learnFromTransactions: vi.fn(),
    suggestCategories: vi.fn()
  }
}));

const expectDateOnly = (value: Date | string | undefined, expected: string) => {
  const normalized = value instanceof Date ? value.toISOString().split('T')[0] : value;
  expect(normalized).toBe(expected);
};

describe('QIFImportService', () => {
  // Sample QIF content
  const validQIFContent = `!Type:Bank
D01/15/2024
T-25.50
PTesco Stores
MGrocery shopping
LFood & Dining
CX
^
D01/20/2024
T2500.00
PEmployer Payment
MSalary deposit
LSalary
C*
^
D01/10/2024
T-100.00
PCheck #1234
MRent payment
LHousing
N1234
^
D12/25/23
T-150.00
POnline Purchase
MAMAZON.COM
LShopping
^`;

  const mockCategories: Category[] = [
    { id: 'food', name: 'Food & Dining', type: 'expense', icon: 'restaurant' },
    { id: 'salary', name: 'Salary', type: 'income', icon: 'briefcase' },
    { id: 'housing', name: 'Housing', type: 'expense', icon: 'home' },
    { id: 'shopping', name: 'Shopping', type: 'expense', icon: 'shopping-bag' }
  ];

  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe('parseQIF', () => {
    it('parses valid QIF content', () => {
      const result = qifImportService.parseQIF(validQIFContent);

      expect(result.accountType).toBe('Bank');
      expect(result.transactions).toHaveLength(4);
    });

    it('parses transactions correctly', () => {
      const result = qifImportService.parseQIF(validQIFContent);
      const [trx1, trx2, trx3, trx4] = result.transactions;

      // First transaction
      expect(trx1).toEqual({
        date: '2024-01-15',
        amount: -25.50,
        payee: 'Tesco Stores',
        memo: 'Grocery shopping',
        category: 'Food & Dining',
        cleared: true
      });

      // Second transaction
      expect(trx2).toEqual({
        date: '2024-01-20',
        amount: 2500,
        payee: 'Employer Payment',
        memo: 'Salary deposit',
        category: 'Salary',
        cleared: true
      });

      // Third transaction with check number
      expect(trx3).toEqual({
        date: '2024-01-10',
        amount: -100,
        payee: 'Check #1234',
        memo: 'Rent payment',
        category: 'Housing',
        checkNumber: '1234'
      });

      // Fourth transaction with 2-digit year
      expect(trx4).toEqual({
        date: '2023-12-25',
        amount: -150,
        payee: 'Online Purchase',
        memo: 'AMAZON.COM',
        category: 'Shopping'
      });
    });

    it('handles different date formats', () => {
      const qifWithVariousDates = `!Type:Bank
D1/5/2024
T-10.00
PTest 1
^
D12/25'23
T-20.00
PTest 2
^
D06/30/2024
T-30.00
PTest 3
^`;

      const result = qifImportService.parseQIF(qifWithVariousDates);
      
      expect(result.transactions[0].date).toBe('2024-01-05');
      expect(result.transactions[1].date).toBe('2023-12-25');
      expect(result.transactions[2].date).toBe('2024-06-30');
    });

    it('handles different amount formats', () => {
      const qifWithVariousAmounts = `!Type:Bank
D01/01/2024
T1,234.56
PPositive with comma
^
D01/02/2024
T-987.65
PNegative with minus
^
D01/03/2024
T(543.21)
PNegative with parentheses
^
D01/04/2024
T£100.00
PWith currency symbol
^`;

      const result = qifImportService.parseQIF(qifWithVariousAmounts);
      
      expect(result.transactions[0].amount).toBe(1234.56);
      expect(result.transactions[1].amount).toBe(-987.65);
      expect(result.transactions[2].amount).toBe(-543.21);
      expect(result.transactions[3].amount).toBe(100);
    });

    it('handles investment account type', () => {
      const investmentQIF = `!Type:Invst
D01/15/2024
NBuy
YAAPL
I150.50
Q10
U1505.00
T1505.00
^`;

      const result = qifImportService.parseQIF(investmentQIF);
      expect(result.accountType).toBe('Invst');
      expect(result.transactions[0].amount).toBe(1505);
    });

    it('handles transactions without optional fields', () => {
      const minimalQIF = `!Type:Bank
D01/01/2024
T-50.00
^
D01/02/2024
T100.00
PPayee Only
^`;

      const result = qifImportService.parseQIF(minimalQIF);
      
      expect(result.transactions[0]).toEqual({
        date: '2024-01-01',
        amount: -50
      });
      
      expect(result.transactions[1]).toEqual({
        date: '2024-01-02',
        amount: 100,
        payee: 'Payee Only'
      });
    });

    it('handles categories with brackets', () => {
      const qifWithBrackets = `!Type:Bank
D01/01/2024
T-50.00
L[Food & Dining]
^
D01/02/2024
T-100.00
L[Housing]/Rent
^`;

      const result = qifImportService.parseQIF(qifWithBrackets);
      
      expect(result.transactions[0].category).toBe('Food & Dining');
      expect(result.transactions[1].category).toBe('Housing/Rent');
    });

    it('handles empty content', () => {
      const result = qifImportService.parseQIF('');
      expect(result.transactions).toHaveLength(0);
      expect(result.accountType).toBeUndefined();
    });

    it('handles content without type declaration', () => {
      const qifWithoutType = `D01/01/2024
T-50.00
PTest Transaction
^`;

      const result = qifImportService.parseQIF(qifWithoutType);
      expect(result.accountType).toBeUndefined();
      expect(result.transactions).toHaveLength(1);
    });

    it('skips !Account header blocks instead of parsing their fields as a transaction', () => {
      // Regression: inside an !Account block, 'N' is the account NAME, 'T' the
      // account TYPE (e.g. "Bank") and '$' the balance. The parser used to feed
      // "Bank" into the amount parser and crash with a DecimalError, so QIF
      // files with account headers — including Reckley's own exports —
      // could never be re-imported.
      const qifWithAccountHeader = `!Account
NEveryday Checking
TBank
$-250.50
^
!Type:Bank
D01/15/2024
T-54.99
PCoffee beans
LFood
^
D01/20/2024
T100.00
PCashback rebate
LRewards
^`;

      const result = qifImportService.parseQIF(qifWithAccountHeader);

      expect(result.accountType).toBe('Bank');
      // Only the two real transactions — no phantom row from the header block
      expect(result.transactions).toHaveLength(2);
      expect(result.transactions[0]).toEqual({
        date: '2024-01-15',
        amount: -54.99,
        payee: 'Coffee beans',
        category: 'Food'
      });
      expect(result.transactions[1]).toEqual({
        date: '2024-01-20',
        amount: 100,
        payee: 'Cashback rebate',
        category: 'Rewards'
      });
    });

    it('does not leak account-header fields into the first transaction when the header block is unterminated', () => {
      // Some exporters omit the '^' after the !Account block and go straight
      // to !Type: — header fields must still not bleed into transactions.
      const qifUnterminatedHeader = `!Account
NEveryday Checking
TBank
!Type:Bank
D01/15/2024
T-54.99
PCoffee beans
^`;

      const result = qifImportService.parseQIF(qifUnterminatedHeader);

      expect(result.accountType).toBe('Bank');
      expect(result.transactions).toHaveLength(1);
      expect(result.transactions[0]).toEqual({
        date: '2024-01-15',
        amount: -54.99,
        payee: 'Coffee beans'
      });
    });
  });

  describe('importTransactions', () => {
    const existingTransactions: Transaction[] = [
      {
        id: '1',
        date: '2024-01-01',
        description: 'Existing transaction',
        amount: 50,
        type: 'expense',
        accountId: 'acc1',
        category: 'food',
        cleared: true,
        recurring: false
      }
    ];

    it('imports transactions successfully', async () => {
      const result = await qifImportService.importTransactions(
        validQIFContent,
        'acc1',
        existingTransactions
      );

      expect(result.newTransactions).toBe(4);
      expect(result.duplicates).toBe(0);
      expect(result.transactions).toHaveLength(4);

      const [trx1, trx2, trx3, _trx4] = result.transactions;

      // Check first transaction (signed convention: expense stored negative).
      // No app categories were provided, so the file's category names cannot
      // match anything — rows import UNCATEGORISED (never raw text).
      expect(trx1).toMatchObject({
        date: expect.any(Date),
        description: 'Tesco Stores - Grocery shopping',
        amount: -25.50,
        type: 'expense',
        accountId: 'acc1',
        category: '',
        cleared: true
      });
      expectDateOnly(trx1.date, '2024-01-15');

      // Check second transaction
      expect(trx2).toMatchObject({
        date: expect.any(Date),
        description: 'Employer Payment - Salary deposit',
        amount: 2500,
        type: 'income',
        accountId: 'acc1',
        category: '',
        cleared: true
      });
      expectDateOnly(trx2.date, '2024-01-20');

      // Check third transaction with check number (signed convention: expense negative)
      expect(trx3).toMatchObject({
        date: expect.any(Date),
        description: 'Check #1234 - Rent payment',
        amount: -100,
        type: 'expense',
        accountId: 'acc1',
        category: '',
        cleared: false,
        notes: 'Check #: 1234'
      });
      expectDateOnly(trx3.date, '2024-01-10');

      // The file's category names are reported for visibility.
      expect(result.unmatchedCategories.map(c => c.name)).toEqual(
        expect.arrayContaining(['Food & Dining', 'Salary', 'Housing'])
      );
    });

    it('leaves out a row with the same signed amount on the same day in this account, and names it', async () => {
      const existingWithDuplicate: Transaction[] = [
        {
          id: '1',
          date: '2024-01-15',
          description: 'Tesco Stores purchase',
          amount: -25.50,
          type: 'expense',
          accountId: 'acc1',
          category: 'food',
          cleared: true,
          recurring: false
        }
      ];

      const result = await qifImportService.importTransactions(
        validQIFContent,
        'acc1',
        existingWithDuplicate
      );

      expect(result.duplicates).toBe(1);
      expect(result.newTransactions).toBe(3);
      expect(result.skippedDuplicates).toEqual([
        expect.objectContaining({
          index: 0,
          date: '2024-01-15',
          description: 'Tesco Stores - Grocery shopping',
          amount: -25.5,
          existingId: '1',
          existingDescription: 'Tesco Stores purchase',
          dayGap: 0
        })
      ]);
      expect(result.possibleDuplicates).toEqual([]);
    });

    it('does not dedupe a same-day refund (+X) of a signed expense (-X)', async () => {
      const existingSignedExpense: Transaction[] = [
        {
          id: '1',
          date: '2024-01-15',
          description: 'Tesco Stores purchase',
          amount: -25.50,
          type: 'expense',
          accountId: 'acc1',
          category: 'food',
          cleared: true,
          recurring: false
        }
      ];

      const refundQIF = `!Type:Bank
D01/15/2024
T25.50
PTesco Stores
MRefund
^`;

      const result = await qifImportService.importTransactions(
        refundQIF,
        'acc1',
        existingSignedExpense
      );

      // A refund keeps its source sign: +25.50 is money IN, not a duplicate
      // of the -25.50 expense.
      expect(result.duplicates).toBe(0);
      expect(result.newTransactions).toBe(1);
      expect(result.transactions[0]).toMatchObject({
        amount: 25.50,
        type: 'income'
      });
    });

    it('still dedupes a same-day signed expense with matching payee', async () => {
      const existingSignedExpense: Transaction[] = [
        {
          id: '1',
          date: '2024-01-15',
          description: 'Tesco Stores purchase',
          amount: -25.50,
          type: 'expense',
          accountId: 'acc1',
          category: 'food',
          cleared: true,
          recurring: false
        }
      ];

      const duplicateQIF = `!Type:Bank
D01/15/2024
T-25.50
PTesco Stores
^`;

      const result = await qifImportService.importTransactions(
        duplicateQIF,
        'acc1',
        existingSignedExpense
      );

      expect(result.duplicates).toBe(1);
      expect(result.newTransactions).toBe(0);
    });

    it('compares amounts signed: an expense stored positive is a different amount, not a duplicate', async () => {
      const existingLegacyExpense: Transaction[] = [
        {
          id: '1',
          date: '2024-01-15',
          description: 'Tesco Stores purchase',
          amount: 25.50, // legacy rows stored expenses as positive magnitudes
          type: 'expense',
          accountId: 'acc1',
          category: 'food',
          cleared: true,
          recurring: false
        }
      ];

      const duplicateQIF = `!Type:Bank
D01/15/2024
T-25.50
PTesco Stores
^`;

      const result = await qifImportService.importTransactions(
        duplicateQIF,
        'acc1',
        existingLegacyExpense
      );

      // The magnitude fallback is gone (owner, 2 Dec 2026): +25.50 held is
      // money in, and cannot account for -25.50 going out.
      expect(result.duplicates).toBe(0);
      expect(result.newTransactions).toBe(1);
    });

    it('the words never gate a match: same day and same signed amount is a duplicate with no payee at all', async () => {
      const existingSignedExpense: Transaction[] = [
        {
          id: '1',
          date: '2024-01-15',
          description: 'Tesco Stores purchase',
          amount: -25.50,
          type: 'expense',
          accountId: 'acc1',
          category: 'food',
          cleared: true,
          recurring: false
        }
      ];

      const noPayeeQIF = `!Type:Bank
D01/15/2024
T-25.50
^`;

      const result = await qifImportService.importTransactions(
        noPayeeQIF,
        'acc1',
        existingSignedExpense
      );

      expect(result.duplicates).toBe(1);
      expect(result.newTransactions).toBe(0);
    });

    describe('the one duplicate rule (owner, 2 Dec 2026)', () => {
      const heldExpense = (over: Partial<Transaction> = {}): Transaction => ({
        id: 'held-1',
        date: '2024-03-10',
        description: 'Corner Shop',
        amount: -42.1,
        type: 'expense',
        accountId: 'acc1',
        category: 'food',
        cleared: false,
        recurring: false,
        ...over
      });
      const fileOn = (date: string): string => `!Type:Bank
D${date}
T-42.10
PCARD PAYMENT TO CORNER SHOP
^`;

      it('compares with the destination account only: the same money in another account is not a duplicate', async () => {
        const result = await qifImportService.importTransactions(
          fileOn('03/10/2024'),
          'acc1',
          [heldExpense({ accountId: 'acc2' })]
        );

        // Before the ruling this was left out: the check read every account's rows.
        expect(result.duplicates).toBe(0);
        expect(result.newTransactions).toBe(1);
      });

      it('leaves out a row a day from a held one', async () => {
        const result = await qifImportService.importTransactions(fileOn('03/11/2024'), 'acc1', [heldExpense()]);
        expect(result.skippedDuplicates.map(row => row.dayGap)).toEqual([1]);
        expect(result.newTransactions).toBe(0);
      });

      it('leaves out a row two days from a held one as possible, and imports it when chosen', async () => {
        const byDefault = await qifImportService.importTransactions(fileOn('03/12/2024'), 'acc1', [heldExpense()]);
        expect(byDefault.skippedDuplicates).toEqual([]);
        expect(byDefault.possibleDuplicates).toEqual([
          expect.objectContaining({ index: 0, existingId: 'held-1', existingDescription: 'Corner Shop', dayGap: 2 })
        ]);
        expect(byDefault.duplicates).toBe(1);
        expect(byDefault.newTransactions).toBe(0);

        const chosen = await qifImportService.importTransactions(fileOn('03/12/2024'), 'acc1', [heldExpense()], {
          importAnyway: [0]
        });
        expect(chosen.possibleDuplicates).toEqual([]);
        expect(chosen.duplicates).toBe(0);
        expect(chosen.newTransactions).toBe(1);
      });

      it('matches nothing four days apart', async () => {
        const result = await qifImportService.importTransactions(fileOn('03/14/2024'), 'acc1', [heldExpense()]);
        expect(result.duplicates).toBe(0);
        expect(result.newTransactions).toBe(1);
      });

      it('pairs one to one: two identical file rows against one held row are one duplicate and one new', async () => {
        const result = await qifImportService.importTransactions(
          `${fileOn('03/10/2024')}\n${fileOn('03/10/2024').replace('!Type:Bank\n', '')}`,
          'acc1',
          [heldExpense()]
        );
        expect(result.duplicates).toBe(1);
        expect(result.newTransactions).toBe(1);
      });

      it('finds before the import what the import then leaves out', () => {
        const parsed = qifImportService.parseQIF(fileOn('03/12/2024'));
        const found = qifImportService.findDuplicates(parsed.transactions, 'acc1', [heldExpense()]);
        expect(found.close).toEqual([]);
        expect(found.possible.map(match => match.incomingIndex)).toEqual([0]);
        expect(qifImportService.findDuplicates(parsed.transactions, 'acc2', [heldExpense()]).possible).toEqual([]);
      });
    });

    it('auto-categorizes transactions when enabled', async () => {
      const qifWithoutCategories = `!Type:Bank
D01/01/2024
T-25.00
PGrocery Store
^
D01/02/2024
T3000.00
PPayroll
^`;

      (smartCategorizationService.learnFromTransactions as any).mockImplementation(() => {});
      (smartCategorizationService.suggestCategories as any).mockImplementation((transaction: any) => {
        if (transaction.description?.includes('Grocery')) {
          return [{ categoryId: 'food', confidence: 0.8, reason: 'Merchant match' }];
        }
        if (transaction.description?.includes('Payroll')) {
          return [{ categoryId: 'salary', confidence: 0.9, reason: 'Keyword match' }];
        }
        return [];
      });

      const result = await qifImportService.importTransactions(
        qifWithoutCategories,
        'acc1',
        existingTransactions,
        {
          autoCategorize: true,
          categories: mockCategories
        }
      );

      expect(smartCategorizationService.learnFromTransactions).toHaveBeenCalledWith(
        existingTransactions,
        mockCategories
      );

      expect(result.transactions[0].category).toBe('food');
      expect(result.transactions[1].category).toBe('salary');
    });

    it('auto-categorizes unmatched rows but never overrides matched file categories', async () => {
      (smartCategorizationService.suggestCategories as any).mockReturnValue([
        { categoryId: 'different', confidence: 0.9, reason: 'Test' }
      ]);

      // 'Salary' exists as a detail category (matches the QIF name);
      // 'Food & Dining' does not — that row imports blank and the
      // auto-categorize pass is allowed to fill it.
      const detailCategories: Category[] = [
        { id: 'sub-income', name: 'Income', type: 'income', level: 'sub' },
        { id: 'det-salary', name: 'Salary', type: 'income', level: 'detail', parentId: 'sub-income' }
      ];

      const result = await qifImportService.importTransactions(
        validQIFContent,
        'acc1',
        existingTransactions,
        {
          autoCategorize: true,
          categories: detailCategories
        }
      );

      expect(result.transactions[0].category).toBe('different');   // unmatched → suggestion
      expect(result.transactions[1].category).toBe('det-salary');  // matched → preserved
    });

    it('handles transactions with only payee', async () => {
      const qifPayeeOnly = `!Type:Bank
D01/01/2024
T-50.00
PSimple Payee
^`;

      const result = await qifImportService.importTransactions(
        qifPayeeOnly,
        'acc1',
        []
      );

      expect(result.transactions[0].description).toBe('Simple Payee');
    });

    it('handles transactions with only memo', async () => {
      const qifMemoOnly = `!Type:Bank
D01/01/2024
T-50.00
MJust a memo
^`;

      const result = await qifImportService.importTransactions(
        qifMemoOnly,
        'acc1',
        []
      );

      expect(result.transactions[0].description).toBe('Just a memo');
    });

    it('handles transactions with neither payee nor memo', async () => {
      const qifMinimal = `!Type:Bank
D01/01/2024
T-50.00
^`;

      const result = await qifImportService.importTransactions(
        qifMinimal,
        'acc1',
        []
      );

      expect(result.transactions[0].description).toBe('QIF Transaction');
    });

    it('handles same payee and memo', async () => {
      const qifSamePayeeMemo = `!Type:Bank
D01/01/2024
T-50.00
PSame Text
MSame Text
^`;

      const result = await qifImportService.importTransactions(
        qifSamePayeeMemo,
        'acc1',
        []
      );

      expect(result.transactions[0].description).toBe('Same Text');
    });

    it('correctly determines transaction type from amount', async () => {
      const result = await qifImportService.importTransactions(
        validQIFContent,
        'acc1',
        []
      );

      // Negative amounts should be expenses
      expect(result.transactions[0].type).toBe('expense'); // -25.50
      expect(result.transactions[2].type).toBe('expense'); // -100
      expect(result.transactions[3].type).toBe('expense'); // -150

      // Positive amounts should be income
      expect(result.transactions[1].type).toBe('income'); // 2500
    });

    it('handles year boundary correctly for 2-digit years', () => {
      // Mock current year as 2024
      vi.setSystemTime(new Date('2024-06-15'));

      const qifWith2DigitYears = `!Type:Bank
D12/31/23
T-100.00
PEnd of 2023
^
D01/01/24
T-200.00
PStart of 2024
^
D12/31/99
T-300.00
POld transaction
^
D01/01/35
T-400.00
PFuture transaction
^`;

      const result = qifImportService.parseQIF(qifWith2DigitYears);

      expect(result.transactions[0].date).toBe('2023-12-31');
      expect(result.transactions[1].date).toBe('2024-01-01');
      expect(result.transactions[2].date).toBe('1999-12-31'); // More than 10 years ahead
      expect(result.transactions[3].date).toBe('1935-01-01'); // Actually 35 is interpreted as 1935

      vi.useRealTimers();
    });
  });

  describe('edge cases', () => {
    it('handles malformed transactions', async () => {
      const malformedQIF = `!Type:Bank
D01/01/2024
PSome payee without amount
^
T-50.00
PAmount without date
^
D01/02/2024
T-75.00
PValid transaction
^`;

      const result = await qifImportService.importTransactions(
        malformedQIF,
        'acc1',
        []
      );

      // Should only import the valid transaction (signed convention: expense negative)
      expect(result.transactions).toHaveLength(1);
      expect(result.transactions[0].amount).toBe(-75);
    });

    it('handles special characters in text fields', async () => {
      const qifWithSpecialChars = `!Type:Bank
D01/01/2024
T-50.00
PMark's & Spencer
MPayment for "special" items
L[Special/Category]
^`;

      const result = await qifImportService.importTransactions(
        qifWithSpecialChars,
        'acc1',
        []
      );

      expect(result.transactions[0].description).toBe('Mark\'s & Spencer - Payment for "special" items');
      // Unmatched category names are never stored on the transaction — the
      // row imports uncategorised and the name is reported instead.
      expect(result.transactions[0].category).toBe('');
      expect(result.unmatchedCategories).toEqual([{ name: 'Special/Category', count: 1 }]);
    });

    it('handles very large amounts', async () => {
      const qifWithLargeAmount = `!Type:Bank
D01/01/2024
T999999.99
PLarge deposit
^
D01/02/2024
T-888888.88
PLarge withdrawal
^`;

      const result = await qifImportService.importTransactions(
        qifWithLargeAmount,
        'acc1',
        []
      );

      // Signed convention: positive deposit stays positive, negative withdrawal stays negative
      expect(result.transactions[0].amount).toBe(999999.99);
      expect(result.transactions[1].amount).toBe(-888888.88);
    });

    it('handles Windows line endings', async () => {
      const qifWithCRLF = "!Type:Bank\r\nD01/01/2024\r\nT-50.00\r\nPTest\r\n^\r\n";

      const result = await qifImportService.importTransactions(
        qifWithCRLF,
        'acc1',
        []
      );

      // Signed convention: expense stored negative
      expect(result.transactions).toHaveLength(1);
      expect(result.transactions[0].amount).toBe(-50);
    });

    it('handles multiple cleared status indicators', () => {
      const qifWithClearedStatus = `!Type:Bank
D01/01/2024
T-50.00
CX
^
D01/02/2024
T-60.00
C*
^
D01/03/2024
T-70.00
C
^
D01/04/2024
T-80.00
CR
^`;

      const result = qifImportService.parseQIF(qifWithClearedStatus);

      expect(result.transactions[0].cleared).toBe(true); // X
      expect(result.transactions[1].cleared).toBe(true); // *
      expect(result.transactions[2].cleared).toBe(false); // empty
      expect(result.transactions[3].cleared).toBe(false); // R (reconciled, but we treat as not cleared)
    });

    it('handles missing transaction end marker', () => {
      const qifWithoutEndMarker = `!Type:Bank
D01/01/2024
T-50.00
PIncomplete transaction`;

      const result = qifImportService.parseQIF(qifWithoutEndMarker);

      // Should still parse the transaction
      expect(result.transactions).toHaveLength(1);
      expect(result.transactions[0].amount).toBe(-50);
    });
  });

  describe('date order detection (UK vs US)', () => {
    it('detects UK D/M/Y when a day exceeds 12 and parses dates correctly', () => {
      const ukQIF = `!Type:Bank
D13/09/2024
T-50.00
PDay thirteen
^
D25/12/2024
T-75.00
PChristmas
^
D09/02/2024
T-20.00
PNinth of Feb
^`;

      const result = qifImportService.parseQIF(ukQIF);

      expect(result.dateOrder).toBe('dmy');
      expect(result.invalidDateCount).toBe(0);
      expect(result.transactions.map(t => t.date)).toEqual([
        '2024-09-13', // 13 Sep
        '2024-12-25', // 25 Dec
        '2024-02-09'  // 9 Feb
      ]);
    });

    it('does NOT drop UK dates on the 13th-31st (regression for the silent-drop bug)', () => {
      // The old US-only parser turned these into invalid months (e.g. 2024-13-09)
      // which serialised to null and were silently dropped — losing ~60% of a
      // real statement. They must all import now.
      const ukQIF = `!Type:Bank
D13/01/2024
T-1.00
PA
^
D20/03/2024
T-2.00
PB
^
D31/07/2024
T-3.00
PC
^`;

      const result = qifImportService.parseQIF(ukQIF);

      expect(result.dateOrder).toBe('dmy');
      expect(result.transactions).toHaveLength(3);
      expect(result.transactions.map(t => t.date)).toEqual([
        '2024-01-13',
        '2024-03-20',
        '2024-07-31'
      ]);
    });

    it('keeps M/D/Y (US) detection when a month-position value exceeds 12', () => {
      const usQIF = `!Type:Bank
D01/15/2024
T-10.00
PUS date
^
D03/28/2024
T-20.00
PAnother
^`;

      const result = qifImportService.parseQIF(usQIF);

      expect(result.dateOrder).toBe('mdy');
      expect(result.transactions.map(t => t.date)).toEqual(['2024-01-15', '2024-03-28']);
    });

    it('defaults ambiguous files (no field over 12) to M/D/Y', () => {
      const ambiguousQIF = `!Type:Bank
D05/06/2024
T-10.00
PAmbiguous
^`;

      const result = qifImportService.parseQIF(ambiguousQIF);

      expect(result.dateOrder).toBe('mdy');
      expect(result.transactions[0].date).toBe('2024-05-06'); // month 05, day 06
    });

    it('handles UK 2-digit years with day-first order', () => {
      vi.setSystemTime(new Date('2024-06-15'));

      const ukQIF = `!Type:Bank
D13/09'24
T-50.00
PShort year UK
^`;

      const result = qifImportService.parseQIF(ukQIF);

      expect(result.dateOrder).toBe('dmy');
      expect(result.transactions[0].date).toBe('2024-09-13');

      vi.useRealTimers();
    });

    it('parses unambiguous ISO (year-first) dates', () => {
      const isoQIF = `!Type:Bank
D2024-09-13
T-50.00
PISO date
^`;

      const result = qifImportService.parseQIF(isoQIF);

      expect(result.transactions).toHaveLength(1);
      expect(result.transactions[0].date).toBe('2024-09-13');
    });

    it('drops rows with an impossible date and counts them instead of guessing', () => {
      const badQIF = `!Type:Bank
D13/09/2024
T-50.00
PGood
^
D30/02/2024
T-10.00
PImpossible (30 Feb)
^`;

      const result = qifImportService.parseQIF(badQIF);

      // 13>12 makes this a day-first file; 30 Feb is not a real date → dropped.
      expect(result.dateOrder).toBe('dmy');
      expect(result.transactions).toHaveLength(1);
      expect(result.transactions[0].date).toBe('2024-09-13');
      expect(result.invalidDateCount).toBe(1);
    });

    it('leaves out and counts a row whose amount cannot be read', () => {
      const result = qifImportService.parseQIF(
        '!Type:Bank\nD13/09/2024\nT-10,50\nPCafe\n^\nD14/09/2024\nTabc\nPBroken\n^\nD15/09/2024\nT-3.00\nPShop\n^'
      );

      expect(result.transactions.map(row => row.amount)).toEqual([-10.5, -3]);
      expect(result.noAmountCount).toBe(1);
    });

    it('reports invalidDates through importTransactions', async () => {
      const badQIF = `!Type:Bank
D13/09/2024
T-50.00
PGood
^
D30/02/2024
T-10.00
PImpossible
^`;

      const result = await qifImportService.importTransactions(badQIF, 'acc1', []);

      expect(result.newTransactions).toBe(1);
      expect(result.invalidDates).toBe(1);
    });
  });

  describe('category matching', () => {
    const appCategories: Category[] = [
      { id: 'sub-food', name: 'Food', type: 'expense', level: 'sub' },
      { id: 'det-groceries', name: 'Groceries', type: 'expense', level: 'detail', parentId: 'sub-food' },
      { id: 'sub-income', name: 'Income', type: 'income', level: 'sub' },
      { id: 'det-salary', name: 'Salary', type: 'income', level: 'detail', parentId: 'sub-income' }
    ];

    it('matches QIF categories to existing app category ids and reports unmatched', async () => {
      const qif = `!Type:Bank
D13/01/2024
T-40.00
PSupermarket
LFood:Groceries
^
D15/01/2024
T2000.00
PEmployer
LSalary
^
D16/01/2024
T-10.00
PMystery shop
LObscureThing
^`;

      const result = await qifImportService.importTransactions(qif, 'acc1', [], {
        categories: appCategories
      });

      expect(result.transactions[0].category).toBe('det-groceries'); // matched by path leaf
      expect(result.transactions[1].category).toBe('det-salary');    // matched by name
      expect(result.transactions[2].category).toBe('');              // no match — left uncategorised
      expect(result.matchedCategories).toBe(2);
      expect(result.unmatchedCategories).toEqual([{ name: 'ObscureThing', count: 1 }]);
    });

    it('imports uncategorised (and reports the names) when no app categories are provided', async () => {
      const qif = `!Type:Bank
D13/01/2024
T-40.00
PShop
LGroceries
^`;

      const result = await qifImportService.importTransactions(qif, 'acc1', []);

      expect(result.transactions[0].category).toBe('');
      expect(result.matchedCategories).toBe(0);
      expect(result.unmatchedCategories).toEqual([{ name: 'Groceries', count: 1 }]);
    });
  });

  /**
   * The distinction the whole feature turns on. A QIF states its own categories
   * — Money filed that payment under Groceries because the USER filed it under
   * Groceries — so a matched file category is the user's own data arriving back,
   * not the app forming an opinion. Only the smart-categoriser fallback guesses.
   */
  describe('category provenance', () => {
    const appCategories: Category[] = [
      { id: 'sub-food', name: 'Food', type: 'expense', level: 'sub' },
      { id: 'det-groceries', name: 'Groceries', type: 'expense', level: 'detail', parentId: 'sub-food' }
    ];

    const qifWithCategory = `!Type:Bank
D13/01/2024
T-40.00
PSupermarket
LFood:Groceries
^`;

    const qifWithoutCategory = `!Type:Bank
D13/01/2024
T-40.00
PSupermarket
^`;

    it('treats a category the FILE stated as confirmed — it is the user\'s own data', async () => {
      const result = await qifImportService.importTransactions(qifWithCategory, 'acc1', [], {
        categories: appCategories
      });

      expect(result.transactions[0].category).toBe('det-groceries');
      expect(result.transactions[0].categoryConfirmed).toBe(true);
    });

    it('marks a category the app GUESSED as suggested', async () => {
      vi.mocked(smartCategorizationService.learnFromTransactions).mockImplementation(() => {});
      vi.mocked(smartCategorizationService.suggestCategories).mockReturnValue([
        { categoryId: 'det-groceries', confidence: 0.9, reason: 'Merchant match' }
      ]);

      const result = await qifImportService.importTransactions(
        qifWithoutCategory,
        'acc1',
        [{ id: 'existing', date: new Date('2024-01-01'), amount: -1, description: 'x', category: 'det-groceries', accountId: 'acc1', type: 'expense' }],
        { categories: appCategories, autoCategorize: true }
      );

      expect(result.transactions[0].category).toBe('det-groceries');
      expect(result.transactions[0].categoryConfirmed).toBe(false);
    });

    it('never lets a guess overwrite what the file said', async () => {
      vi.mocked(smartCategorizationService.suggestCategories).mockReturnValue([
        { categoryId: 'det-groceries', confidence: 0.99, reason: 'Merchant match' }
      ]);

      const result = await qifImportService.importTransactions(qifWithCategory, 'acc1', [], {
        categories: appCategories,
        autoCategorize: true
      });

      // Same id either way, so the FLAG is what proves which path filled it.
      expect(result.transactions[0].categoryConfirmed).toBe(true);
    });
  });
});

/**
 * A row dated after today is left out, listed apart from the duplicates, and
 * kept out of the pairing (owner, 1 to 2 Dec 2026). "Today" is injected.
 */
describe('QIFImportService: rows dated after today', () => {
  const TODAY = '2026-11-14';
  const held: Transaction = {
    id: 'held-grocer',
    date: new Date('2026-11-14'),
    description: 'Synthetic Grocer',
    amount: -20,
    type: 'expense',
    accountId: 'acc1',
    category: '',
    cleared: false,
  };
  // The future row comes FIRST, so in a pairing that let it in it would claim
  // the held row (ties go to file order) and the real row behind it would
  // import as new.
  const file = `!Type:Bank
D11/15/2026
T-20.00
PSynthetic Grocer
^
D11/13/2026
T-20.00
PSynthetic Grocer
^`;

  it('leaves the row out, lists it apart, and does not count it as a duplicate', async () => {
    const result = await qifImportService.importTransactions(file, 'acc1', [held], { today: TODAY });

    expect(result.futureDated).toEqual([
      { index: 0, date: '2026-11-15', description: 'Synthetic Grocer', amount: -20 },
    ]);
    expect(result.transactions).toHaveLength(0);
    expect(result.duplicates).toBe(1);
  });

  it('does not let the future row take part in duplicate pairing', async () => {
    const result = await qifImportService.importTransactions(file, 'acc1', [held], { today: TODAY });

    // The real row, a day from the held one, is the one matched to it.
    expect(result.skippedDuplicates.map(row => row.index)).toEqual([1]);
    expect(result.skippedDuplicates[0].existingId).toBe('held-grocer');
  });

  it('imports a row dated today', async () => {
    const result = await qifImportService.importTransactions(
      '!Type:Bank\nD11/14/2026\nT-7.00\nPSynthetic Baker\n^', 'acc1', [], { today: TODAY }
    );
    expect(result.futureDated).toEqual([]);
    expect(result.transactions).toHaveLength(1);
  });

  it('lists the same rows for the dialog before the import', () => {
    const parsed = qifImportService.parseQIF(file);
    expect(qifImportService.futureDatedRows(parsed.transactions, TODAY).map(row => row.index)).toEqual([0]);
  });
});
