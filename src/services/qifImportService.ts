import type { Transaction, Category } from '../types';
import { smartCategorizationService } from './smartCategorizationService';
import { buildCategoryMatcher } from '../utils/qifCategoryMatch';
import { isSelfTransferCategory } from '../utils/transferMatch';
import { toDecimal, toNumber } from '../utils/decimal';
import type { StatementDuplicateMatch } from '../utils/statementDuplicates';
import {
  findStatementDuplicatesUpToToday,
  type DatedStatementDuplicateResult
} from '../utils/statementFutureRows';
import { ledgerDate } from '../utils/dayKey';

export interface QIFTransaction {
  date: string;
  amount: number;
  payee?: string;
  memo?: string;
  category?: string;
  checkNumber?: string;
  cleared?: boolean;
}

/** Order of the day/month fields in a QIF date. */
export type QIFDateOrder = 'dmy' | 'mdy';

export interface QIFParseResult {
  transactions: QIFTransaction[];
  accountType?: string;
  /** Day/month field order inferred across the whole file's dates. */
  dateOrder: QIFDateOrder;
  /** Rows dropped because their date could not be parsed (never guessed). */
  invalidDateCount: number;
}

/**
 * A file row left out, or offered for review, because the destination account
 * already holds one like it. Both sides are carried so a person can judge the
 * pairing without opening the register.
 */
export interface QIFDuplicateRow {
  /** Position in the parsed file's transactions: the key `importAnyway` takes. */
  index: number;
  /** The file's date, as the parser read it (YYYY-MM-DD). */
  date: string;
  description: string;
  amount: number;
  existingId: string;
  existingDescription: string;
  existingDate: Date;
  /** Whole calendar days between the two dates. */
  dayGap: number;
}

/**
 * A file row left out because it is dated after today: a transaction records
 * money that has moved (owner, 1 to 2 Dec 2026; utils/statementFutureRows).
 * Listed apart from the duplicates, because it was left out for another
 * reason.
 */
export interface QIFFutureRow {
  /** Position in the parsed file's transactions. */
  index: number;
  /** The file's date, as the parser read it (YYYY-MM-DD). */
  date: string;
  description: string;
  amount: number;
}

export class QIFImportService {
  /**
   * Parse QIF file content
   */
  parseQIF(content: string): QIFParseResult {
    const lines = content.split('\n').map(line => line.trim());
    // First pass: collect transactions keeping each date as its RAW string. QIF
    // gives no format hint, so we can't decide day/month order until we've seen
    // every date in the file (see detectDateOrder).
    const rawTransactions: QIFTransaction[] = [];
    let currentTransaction: Partial<QIFTransaction> = {};
    let accountType: string | undefined;
    let inAccountHeader = false;

    for (const line of lines) {
      if (line.startsWith('!Account')) {
        // Account header block: its fields describe the account, not a
        // transaction. In this block 'N' is the account NAME, 'T' the account
        // TYPE (e.g. "Bank") and '$' the balance — feeding those into the
        // transaction field parser crashed on non-numeric 'T' values.
        inAccountHeader = true;
        continue;
      }

      if (line.startsWith('!Type:')) {
        // Account type declaration
        accountType = line.substring(6);
        inAccountHeader = false;
        continue;
      }

      if (line === '^') {
        if (inAccountHeader) {
          // End of account header block — nothing transactional to record
          inAccountHeader = false;
          currentTransaction = {};
          continue;
        }
        // End of transaction
        if (currentTransaction.date && currentTransaction.amount !== undefined) {
          rawTransactions.push(currentTransaction as QIFTransaction);
        }
        currentTransaction = {};
        continue;
      }

      if (inAccountHeader) {
        // Skip account metadata lines (name/type/balance/description)
        continue;
      }

      // Parse transaction fields
      const fieldType = line.charAt(0);
      const value = line.substring(1);

      switch (fieldType) {
        case 'D': // Date — kept raw here, resolved once the whole file is seen
          currentTransaction.date = value;
          break;
        case 'T': // Amount
        case 'U': // Amount (investment)
          currentTransaction.amount = this.parseAmount(value);
          break;
        case 'P': // Payee
          currentTransaction.payee = value;
          break;
        case 'M': // Memo
          currentTransaction.memo = value;
          break;
        case 'L': // Category
          currentTransaction.category = value.replace(/[[\]]/g, ''); // Remove brackets
          break;
        case 'N': // Check number
          currentTransaction.checkNumber = value;
          break;
        case 'C': // Cleared status
          currentTransaction.cleared = value === 'X' || value === '*';
          break;
      }
    }

    // Add last transaction if exists
    if (currentTransaction.date && currentTransaction.amount !== undefined) {
      rawTransactions.push(currentTransaction as QIFTransaction);
    }

    // Second pass: infer the date order from every raw date, then resolve each
    // to ISO. Rows whose date can't be parsed are dropped and counted — never
    // silently coerced to "today" (which the old parser did, hiding the error).
    const dateOrder = this.detectDateOrder(rawTransactions.map(trx => trx.date));
    const transactions: QIFTransaction[] = [];
    let invalidDateCount = 0;
    for (const trx of rawTransactions) {
      const isoDate = this.parseQIFDate(trx.date, dateOrder);
      if (!isoDate) {
        invalidDateCount++;
        continue;
      }
      trx.date = isoDate;
      transactions.push(trx);
    }

    return { transactions, accountType, dateOrder, invalidDateCount };
  }
  
  /**
   * Split a QIF date into its three raw parts, or null if it isn't a 3-part
   * D/M/Y-style date. Handles the '/' , '.' and '-' separators and Quicken's
   * apostrophe year separator (e.g. 12/25'23).
   */
  private splitDateParts(dateStr: string): string[] | null {
    const cleaned = (dateStr ?? '').replace(/'/g, '/').trim();
    if (!cleaned) {
      return null;
    }
    const parts = cleaned.split(/[/.-]/).map(part => part.trim()).filter(Boolean);
    return parts.length === 3 ? parts : null;
  }

  /**
   * Infer the day/month field order across ALL of a file's dates.
   *
   * QIF carries no format hint, so we reason from the values: a first field
   * greater than 12 can only be a day (→ D/M/Y, e.g. UK / MS Money), a second
   * field greater than 12 can only be a day (→ M/D/Y, e.g. US / Quicken). Real
   * statements always contain a day past the 12th, so this is decisive in
   * practice. Files where nothing exceeds 12 (or that contradict themselves)
   * fall back to M/D/Y — QIF's Quicken heritage.
   */
  private detectDateOrder(rawDates: string[]): QIFDateOrder {
    let dayFirst = false;   // saw a first field that can only be a day
    let monthFirst = false; // saw a second field that can only be a day
    for (const raw of rawDates) {
      const parts = this.splitDateParts(raw);
      if (!parts) {
        continue;
      }
      const first = parseInt(parts[0], 10);
      const second = parseInt(parts[1], 10);
      if (!Number.isFinite(first) || !Number.isFinite(second)) {
        continue;
      }
      // A 4-digit / >31 leading field is a year (ISO YYYY-MM-DD) — no D/M signal.
      if (parts[0].length === 4 || first > 31) {
        continue;
      }
      if (first > 12 && first <= 31) {
        dayFirst = true;
      }
      if (second > 12 && second <= 31) {
        monthFirst = true;
      }
    }
    return dayFirst && !monthFirst ? 'dmy' : 'mdy';
  }

  /**
   * Resolve a raw QIF date to an ISO YYYY-MM-DD string using the detected field
   * order. Returns null for anything that isn't a real calendar date — callers
   * drop those rows rather than inventing a date.
   */
  private parseQIFDate(dateStr: string, order: QIFDateOrder): string | null {
    const parts = this.splitDateParts(dateStr);
    if (!parts) {
      // Non-slash forms (e.g. "5 Jan 2024") — let the platform parser try.
      const cleaned = (dateStr ?? '').replace(/'/g, '/').trim();
      if (!cleaned) {
        return null;
      }
      const parsed = new Date(cleaned);
      return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString().split('T')[0];
    }

    let year: number;
    let month: number;
    let day: number;

    const first = parseInt(parts[0], 10);
    if (parts[0].length === 4 || first > 31) {
      // Year-first ISO form: YYYY-MM-DD (unambiguous).
      year = first;
      month = parseInt(parts[1], 10);
      day = parseInt(parts[2], 10);
    } else {
      const second = parseInt(parts[1], 10);
      year = this.normalizeYear(parts[2]);
      if (order === 'dmy') {
        day = first;
        month = second;
      } else {
        month = first;
        day = second;
      }
    }

    if (!this.isValidYmd(year, month, day)) {
      return null;
    }

    const pad = (value: number, length = 2): string => value.toString().padStart(length, '0');
    return `${pad(year, 4)}-${pad(month)}-${pad(day)}`;
  }

  /**
   * Expand a QIF year to a 4-digit year. 2-digit years assume the current
   * century unless that lands more than ~10 years in the future, in which case
   * the previous century is used (matching Quicken's windowing).
   */
  private normalizeYear(yearStr: string): number {
    const year = parseInt(yearStr, 10);
    if (!Number.isFinite(year)) {
      return NaN;
    }
    if (yearStr.length > 2) {
      return year;
    }
    const currentYear = new Date().getFullYear();
    const century = Math.floor(currentYear / 100) * 100;
    if (year > (currentYear % 100) + 10) {
      return century - 100 + year;
    }
    return century + year;
  }

  /** True only for a real calendar date (rejects e.g. 31 Feb or month 13). */
  private isValidYmd(year: number, month: number, day: number): boolean {
    if (![year, month, day].every(Number.isFinite)) {
      return false;
    }
    if (month < 1 || month > 12 || day < 1 || day > 31) {
      return false;
    }
    const dt = new Date(Date.UTC(year, month - 1, day));
    return dt.getUTCFullYear() === year && dt.getUTCMonth() === month - 1 && dt.getUTCDate() === day;
  }
  
  /**
   * Parse amount, handling negative values
   */
  private parseAmount(value: string): number {
    // Remove currency symbols and spaces
    value = value.replace(/[£$€¥,\s]/g, '');
    
    // Check for negative amount
    const isNegative = value.startsWith('-') || value.startsWith('(') || value.endsWith(')');
    
    // Remove parentheses and negative sign
    value = value.replace(/[()+-]/g, '');

    const amount = toNumber(toDecimal(value));
    return isNegative ? -Math.abs(amount) : Math.abs(amount);
  }
  
  /** What the register will call this row: the payee, then the memo when it adds anything. */
  private describe(qifTrx: QIFTransaction): string {
    let description = qifTrx.payee || '';
    if (qifTrx.memo && qifTrx.memo !== description) {
      description = description ? `${description} - ${qifTrx.memo}` : qifTrx.memo;
    }
    return description || 'QIF Transaction';
  }

  /**
   * Which of a parsed file's rows `targetAccountId` already holds, under the
   * one rule utils/statementDuplicates sets for every statement importer
   * (owner, 2 Dec 2026). Public because the dialog shows the answer before
   * anything is written, and must show the same answer the import then acts
   * on.
   *
   * This replaced a private check with three faults the ruling names: it
   * compared against EVERY account's rows, so a payment in a second account
   * on the same day hid this one; it required the payee's words to match, so
   * a renamed payee imported twice; and it matched an expense stored positive
   * by magnitude, so a refund could hide behind an old row. Amounts are now
   * compared signed, to the exact penny, in this account only.
   *
   * A row dated after `today` pairs with nothing and is named in
   * `afterToday` instead: it is left out whatever the register holds.
   */
  findDuplicates(
    rows: readonly QIFTransaction[],
    targetAccountId: string,
    existingTransactions: readonly Transaction[],
    today?: string
  ): DatedStatementDuplicateResult {
    return findStatementDuplicatesUpToToday(
      rows.map(row => ({
        date: row.date,
        amount: row.amount,
        description: this.describe(row),
        // A QIF row carries no id of its own, so it can never be `certain`.
        fitId: null
      })),
      existingTransactions,
      targetAccountId,
      today
    );
  }

  /**
   * The file's rows dated after `today`, which no import writes (see
   * QIFFutureRow). Public so the dialog can list them before the import, from
   * the same rule the import then applies.
   */
  futureDatedRows(rows: readonly QIFTransaction[], today?: string): QIFFutureRow[] {
    return this.findDuplicates(rows, '', [], today).afterToday.map(index => ({
      index,
      date: rows[index].date,
      description: this.describe(rows[index]),
      amount: rows[index].amount
    }));
  }

  /**
   * Import QIF transactions
   */
  async importTransactions(
    qifContent: string,
    targetAccountId: string,
    existingTransactions: Transaction[],
    options: {
      categories?: Category[];
      autoCategorize?: boolean;
      /**
       * Rows (by position in the parsed file) the person chose to import
       * although the register may already hold them. A `possible` row is left
       * out unless named here; so is a `close` one, which the dialog also
       * lets a person bring back.
       */
      importAnyway?: readonly number[];
      /** The day rows may not be dated after, YYYY-MM-DD; the local day unless a spec holds it still. */
      today?: string;
    } = {}
  ): Promise<{
    transactions: Omit<Transaction, 'id'>[];
    /** How many rows were left out as already held: the two lists below together. */
    duplicates: number;
    /** Left out: the same pence 0 or 1 day from a row this account holds. */
    skippedDuplicates: QIFDuplicateRow[];
    /** Left out: the same pence 2 or 3 days from a row this account holds. */
    possibleDuplicates: QIFDuplicateRow[];
    /** Left out: dated after today. Not counted in `duplicates`. */
    futureDated: QIFFutureRow[];
    newTransactions: number;
    invalidDates: number;
    /** How many rows inherited an existing app category from their QIF category. */
    matchedCategories: number;
    /** Distinct QIF categories with no app match, most common first. */
    unmatchedCategories: { name: string; count: number }[];
  }> {
    const parseResult = this.parseQIF(qifContent);
    const transactions: Omit<Transaction, 'id'>[] = [];

    const found = this.findDuplicates(parseResult.transactions, targetAccountId, existingTransactions, options.today);
    const importAnyway = new Set(options.importAnyway ?? []);
    const asRow = (match: StatementDuplicateMatch): QIFDuplicateRow => {
      const row = parseResult.transactions[match.incomingIndex];
      return {
        index: match.incomingIndex,
        date: row.date,
        description: this.describe(row),
        amount: row.amount,
        existingId: match.heldId,
        existingDescription: match.heldDescription,
        existingDate: match.heldDate,
        dayGap: match.dayGap
      };
    };
    const skippedDuplicates = found.close
      .filter(match => !importAnyway.has(match.incomingIndex))
      .map(asRow);
    const possibleDuplicates = found.possible
      .filter(match => !importAnyway.has(match.incomingIndex))
      .map(asRow);
    const futureDated = this.futureDatedRows(parseResult.transactions, options.today);
    const duplicateIndexes = new Set([...skippedDuplicates, ...possibleDuplicates].map(row => row.index));
    const leftOut = new Set([...duplicateIndexes, ...found.afterToday]);

    // Match the QIF file's own categories to the app's existing ones.
    const categoryMatcher = options.categories && options.categories.length > 0
      ? buildCategoryMatcher(options.categories)
      : null;
    let matchedCategoryCount = 0;
    const unmatchedCategoryCounts = new Map<string, number>();

    for (const [index, qifTrx] of parseResult.transactions.entries()) {
      if (leftOut.has(index)) continue;

      // Signed convention: QIF 'T'/'U' amounts are already signed at the source
      // (expense negative, income positive), so store the signed value directly.
      const amount = qifTrx.amount;
      const type = qifTrx.amount < 0 ? 'expense' : 'income';
      
      const description = this.describe(qifTrx);

      // Category: prefer the QIF file's own category (MS Money already tagged
      // it) matched to a category that exists in the app. A name with no match
      // is left UNCATEGORISED and reported — storing the raw name used to
      // orphan thousands of rows on category ids that don't exist (repaired
      // 2026-07-10); a blank stays visible in the Uncategorised bucket, is
      // fillable by payee memory, and lets the auto-categorize pass below run.
      let resolvedCategory = '';
      if (qifTrx.category) {
        const matchedId = categoryMatcher?.match(qifTrx.category, type) ?? null;
        if (matchedId) {
          resolvedCategory = matchedId;
          matchedCategoryCount++;
        } else {
          unmatchedCategoryCounts.set(
            qifTrx.category,
            (unmatchedCategoryCounts.get(qifTrx.category) ?? 0) + 1
          );
        }
      }

      const transaction: Omit<Transaction, 'id'> = {
        date: ledgerDate(qifTrx.date),
        description,
        amount,
        type,
        accountId: targetAccountId,
        category: resolvedCategory,
        // CONFIRMED, because `resolvedCategory` can only have come from the
        // FILE: a category the user's own QIF states, matched to the category
        // tree they already keep. That is their data, not the app's opinion of
        // it — Money filed it under Groceries because they filed it under
        // Groceries. Only the auto-categorise fallback below guesses, and it
        // marks what it writes.
        categoryConfirmed: true,
        cleared: qifTrx.cleared || false,
        notes: qifTrx.checkNumber ? `Check #: ${qifTrx.checkNumber}` : undefined,
        isRecurring: false
      };
      
      // Auto-categorize if enabled and no category is set
      if (options.autoCategorize && options.categories && !transaction.category) {
        // Train the model if we have existing transactions
        if (existingTransactions.length > 0) {
          smartCategorizationService.learnFromTransactions(existingTransactions, options.categories);
        }
        
        // Get category suggestions
        const suggestions = smartCategorizationService.suggestCategories(transaction as Transaction, 1);

        if (suggestions.length > 0 &&
            suggestions[0].confidence >= 0.7 &&
            // Never "transfer to the account this row is already in" — the same
            // guard the OFX importer carries, for the same reason: the learned
            // merchant key is often the payment channel, which an account's own
            // internal transfers share with every third-party payment.
            !isSelfTransferCategory(options.categories, suggestions[0].categoryId, targetAccountId)) {
          transaction.category = suggestions[0].categoryId;
          // A guess, so it is marked as one — the same rule as the OFX
          // importer. This branch only runs when the file itself said nothing.
          transaction.categoryConfirmed = false;
        }
      }
      
      transactions.push(transaction);
    }
    
    return {
      transactions,
      duplicates: duplicateIndexes.size,
      skippedDuplicates,
      possibleDuplicates,
      futureDated,
      newTransactions: transactions.length,
      invalidDates: parseResult.invalidDateCount,
      matchedCategories: matchedCategoryCount,
      unmatchedCategories: Array.from(unmatchedCategoryCounts, ([name, count]) => ({ name, count }))
        .sort((a, b) => b.count - a.count)
    };
  }
}

export const qifImportService = new QIFImportService();
