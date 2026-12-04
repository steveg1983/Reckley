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
 */

import { toDecimal, type DecimalInstance } from '../../utils/decimal';
import { formatDecimal } from '../../utils/decimal-format';

/** The slice of Transaction this module reads. */
export interface TransactionForDividends {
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

const REINVESTED_PREFIX = 'Dividend reinvested: ';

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
  /** Everything paid, cash and reinvested together. */
  total: DecimalInstance;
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
  transactions: readonly TransactionForDividends[]
): HoldingDividends {
  const accounts = new Set(accountIds);
  let count = 0;
  let total = toDecimal('0');
  let reinvested = toDecimal('0');
  let lastDay = '';
  let lastChoice: DividendChoice | null = null;
  for (const row of transactions) {
    if (!accounts.has(row.accountId)) continue;
    const choice = choiceOf(row.description, symbol);
    if (choice === null) continue;
    const amount = toDecimal(row.amount);
    count += 1;
    total = total.plus(amount);
    if (choice === 'shares') reinvested = reinvested.plus(amount);
    const day = dayOf(row.date);
    // Two on one day: shares wins, so the answer does not depend on row order.
    if (day > lastDay || (day === lastDay && choice === 'shares')) {
      lastDay = day;
      lastChoice = choice;
    }
  }
  return { count, total, reinvested, lastChoice };
}
