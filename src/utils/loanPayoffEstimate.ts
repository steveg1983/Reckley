import { addMonths, selectExpectedItems, type ExpectedSourceTransaction, type LabelOrder } from './expectedItems';
import { carriesInterestRate } from './interestRate';
import { loanPayoff, type LoanPayoff } from './loanPayoff';
import { LOAN_HORIZON_YEARS } from './loanPayoffWords';
import type { ExpectedPlanItem, ExpectedSay } from '../types';

/**
 * THE PAYOFF ESTIMATE FOR ONE ACCOUNT, from what the app already holds.
 *
 * WHAT COUNTS AS A PAYMENT is read from the one selector every forecast
 * surface reads (utils/expectedItems), over the next forty years: the money
 * expected INTO the account from the patterns its owner confirmed and the
 * items they added by hand, with their skips and changed amounts obeyed, and
 * anything late counted (on today). Money expected OUT of the account is left
 * out on purpose: a lender's interest charge that was confirmed as recurring
 * is what the RATE models, and counting both would take the interest twice.
 *
 * WHAT IS OWED is the account's balance as every other screen shows it: money
 * owed is a negative balance.
 *
 * Null when there is no estimate to make: the account is not money owed, its
 * owner has not said a rate, or nothing is owed.
 */

export interface LoanPayoffAccount {
  id: string;
  type: unknown;
  balance: number;
  interestRate?: number | null;
}

export interface LoanPayoffEstimateInput {
  account: LoanPayoffAccount;
  transactions: readonly ExpectedSourceTransaction[];
  /** The confirmed patterns' stored answer keys (confirmedRecurringKeys). */
  confirmedKeys: ReadonlySet<string>;
  handMade: readonly ExpectedPlanItem[];
  says: readonly ExpectedSay[];
  /** The person's local day, YYYY-MM-DD. */
  today: string;
  compareLabels: LabelOrder;
}

export interface LoanPayoffEstimate {
  payoff: LoanPayoff;
  /** The rate the estimate was made at, a percentage a year. */
  rate: number;
}

export function estimateLoanPayoff(input: LoanPayoffEstimateInput): LoanPayoffEstimate | null {
  const { account, today } = input;
  if (!carriesInterestRate(account.type)) return null;
  const rate = account.interestRate;
  if (rate === null || rate === undefined || !Number.isFinite(rate)) return null;
  if (!(account.balance < 0)) return null;

  const until = addMonths(today, LOAN_HORIZON_YEARS * 12, Number(today.slice(8, 10)));
  const { expected } = selectExpectedItems({
    transactions: input.transactions,
    confirmedKeys: input.confirmedKeys,
    today,
    until,
    accountId: account.id,
    handMade: input.handMade,
    says: input.says,
    compareLabels: input.compareLabels,
  });
  const payoff = loanPayoff({
    owed: -account.balance,
    annualRatePercent: rate,
    payments: expected.filter(item => item.direction === 'in').map(item => ({ date: item.date, amount: item.amount })),
    today,
    until,
  });
  return { payoff, rate };
}
