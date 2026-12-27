/**
 * A holding's dividends: the words their register rows carry, and what a
 * holding has been paid so far.
 *
 * A dividend is CASH and lives in the ledger (owner, 26 Aug 2026), so there
 * is no dividend table. Paid as cash it is one income row in the portfolio's
 * cash; taken as new shares it is one income row of the shares' cost in the
 * portfolio itself, beside a `reinvest` event (owner, 1 Dec 2026: "a
 * reinvested dividend still records income equal to the cost of the new
 * shares, cash balance untouched").
 *
 * Both rows are found again the way a trade's rows are
 * (tradeDateCompanions): by the exact description the writer wrote. A row
 * somebody has reworded is theirs and matches nothing, which is that
 * module's standing rule and this one's.
 *
 * TAX TAKEN OFF BEFORE IT WAS PAID (owner, 27 Dec 2026) goes in the same row,
 * as split lines: the dividend before tax, and the tax against it. The row
 * stays the money that moved, which is the one figure the statement has, so
 * it reconciles as it is and moves or goes with its trade as one row.
 *
 * CASH LEFT OVER when new shares did not use the whole dividend is a second
 * income row where the cash landed. It is the same dividend, so it adds to
 * what was paid and is not another payment.
 */

import { toDecimal, type DecimalInstance } from '../../utils/decimal';
import { formatDecimal } from '../../utils/decimal-format';
import type { TransactionSplit, TransactionSplitInput } from '../../types';

/** The slice of Transaction this module reads. */
export interface TransactionForDividends {
  id: string;
  accountId: string;
  /** YYYY-MM-DD or Date. */
  date: string | Date;
  description: string;
  amount: number | string;
}

export type DividendChoice = 'cash' | 'shares';

/** A dividend paid as cash. */
export const cashDividendDescription = (symbol: string): string => `Dividend: ${symbol}`;

/** A dividend taken as new shares; the units are in the words, as a buy's are. */
export const reinvestedDividendDescription = (quantity: DecimalInstance, symbol: string): string =>
  `Dividend reinvested: ${formatDecimal(quantity, 4)} ${symbol}`;

/** What was left of a dividend after it bought `quantity` new shares. */
export const leftoverDividendDescription = (quantity: DecimalInstance, symbol: string): string =>
  `Dividend cash left over from ${formatDecimal(quantity, 4)} ${symbol}`;

const REINVESTED_PREFIX = 'Dividend reinvested: ';
const LEFTOVER_PREFIX = 'Dividend cash left over from ';

/**
 * The split lines of a dividend row that had tax taken off: the dividend
 * before tax, then the tax. They come to `net`, the money that moved.
 */
export function taxedDividendLines(dividend: {
  net: DecimalInstance;
  tax: DecimalInstance;
  dividendCategoryId: string;
  taxCategoryId: string;
}): TransactionSplitInput[] {
  return [
    { category: dividend.dividendCategoryId, amount: dividend.net.plus(dividend.tax).toNumber(), memo: 'Before tax' },
    { category: dividend.taxCategoryId, amount: dividend.tax.negated().toNumber(), memo: 'Tax taken off' }
  ];
}

const dayOf = (date: string | Date): string => {
  if (typeof date === 'string') return date.slice(0, 10);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
};

const choiceOf = (description: string, symbol: string): DividendChoice | null => {
  if (description === cashDividendDescription(symbol)) return 'cash';
  if (description.startsWith(REINVESTED_PREFIX) && description.endsWith(` ${symbol}`)) return 'shares';
  return null;
};

export interface HoldingDividends {
  /** How many dividend rows were found. */
  count: number;
  /** Everything paid, cash and reinvested together, before any tax taken off. */
  total: DecimalInstance;
  /** The part of `total` taken off as tax before it was paid. */
  tax: DecimalInstance;
  /** The part of `total` that was taken as new shares. */
  reinvested: DecimalInstance;
  /**
   * How the most recent one was taken: the form's starting choice (owner,
   * 1 Dec 2026: "per-holding default remembered, choice offered each time").
   * Null when the holding has had none.
   */
  lastChoice: DividendChoice | null;
}

/**
 * What one holding has been paid, read from the portfolio's own accounts
 * (the portfolio and its nested cash). The same symbol held in another
 * portfolio is another holding and is not counted here.
 */
export function holdingDividends(
  symbol: string,
  accountIds: readonly string[],
  transactions: readonly TransactionForDividends[],
  splits: readonly Pick<TransactionSplit, 'transactionId' | 'amount'>[]
): HoldingDividends {
  const accounts = new Set(accountIds);
  const taxByRow = new Map<string, DecimalInstance>();
  for (const line of splits) {
    if (line.amount >= 0) continue;
    const taken = taxByRow.get(line.transactionId) ?? toDecimal('0');
    taxByRow.set(line.transactionId, taken.minus(line.amount));
  }
  let count = 0;
  let tax = toDecimal('0');
  let total = toDecimal('0');
  let reinvested = toDecimal('0');
  let lastDay = '';
  let lastChoice: DividendChoice | null = null;
  for (const row of transactions) {
    if (!accounts.has(row.accountId)) continue;
    const amount = toDecimal(row.amount);
    if (row.description.startsWith(LEFTOVER_PREFIX) && row.description.endsWith(` ${symbol}`)) {
      total = total.plus(amount);
      continue;
    }
    const choice = choiceOf(row.description, symbol);
    if (choice === null) continue;
    const taken = taxByRow.get(row.id) ?? toDecimal('0');
    count += 1;
    tax = tax.plus(taken);
    total = total.plus(amount).plus(taken);
    if (choice === 'shares') reinvested = reinvested.plus(amount);
    const day = dayOf(row.date);
    // Two on one day: shares wins, so the answer does not depend on row order.
    if (day > lastDay || (day === lastDay && choice === 'shares')) {
      lastDay = day;
      lastChoice = choice;
    }
  }
  return { count, total, tax, reinvested, lastChoice };
}
