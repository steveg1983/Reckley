import { addMonths, selectExpectedItems, type ExpectedSourceTransaction, type LabelOrder } from './expectedItems';
import { fixedSumFigures, type FixedSumFigures } from './fixedSumLoan';
import { carriesInterestRate } from './interestRate';
import { loanPayoff, monthsAfter, type LoanPayment, type LoanPayoff } from './loanPayoff';
import { LOAN_HORIZON_YEARS } from './loanPayoffWords';
import type { ExpectedPlanItem, ExpectedSay, InterestMethod } from '../types';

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
 * TWO WAYS A LENDER CHARGES INTEREST (owner, 3 Dec 2026):
 * * Added as it goes ('reducing', and a rate with no method said): the rate is
 *   modelled, daily on what is owed and added monthly (utils/loanPayoff).
 * * Added in full at the start ('added', most car finance): the interest is
 *   already in what is owed, so none is modelled on top. When nothing is
 *   expected into the account but the owner entered the monthly payment, the
 *   estimate is made from that, a month from today and monthly after, and
 *   says so. The three figures, when all are known, give the interest over
 *   the whole loan, the flat rate and the APR (utils/fixedSumLoan).
 *
 * Null when there is no estimate to make: the account is not money owed, its
 * owner has said neither a rate nor that the interest was added at the start,
 * or nothing is owed.
 */

export interface LoanPayoffAccount {
  id: string;
  type: unknown;
  balance: number;
  interestRate?: number | null;
  interestMethod?: InterestMethod | null;
  loanAmountBorrowed?: number | null;
  loanMonthlyPayment?: number | null;
  loanTermMonths?: number | null;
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

export type LoanPayoffEstimate =
  | {
      method: 'reducing';
      payoff: LoanPayoff;
      /** The rate the estimate was made at, a percentage a year. */
      rate: number;
    }
  | {
      method: 'added';
      payoff: LoanPayoff;
      /** The monthly payment the estimate was made from, when nothing was expected in; else null. */
      statedMonthlyPayment: number | null;
      /** What the three figures come to, when all three are known. */
      figures: FixedSumFigures | null;
    };

/** The three figures' derivation, when all three are stored and agree. */
const figuresOf = (account: LoanPayoffAccount): FixedSumFigures | null => {
  const loanAmountBorrowed = account.loanAmountBorrowed ?? null;
  const loanMonthlyPayment = account.loanMonthlyPayment ?? null;
  const loanTermMonths = account.loanTermMonths ?? null;
  if (loanAmountBorrowed === null || loanMonthlyPayment === null || loanTermMonths === null) return null;
  const answer = fixedSumFigures({ borrowed: loanAmountBorrowed, monthlyPayment: loanMonthlyPayment, termMonths: loanTermMonths });
  return answer.ok ? answer.figures : null;
};

export function estimateLoanPayoff(input: LoanPayoffEstimateInput): LoanPayoffEstimate | null {
  const { account, today } = input;
  if (!carriesInterestRate(account.type)) return null;
  const rate = account.interestRate;
  const rateSaid = rate !== null && rate !== undefined && Number.isFinite(rate);
  const method: InterestMethod | null = account.interestMethod === 'added' ? 'added' : rateSaid ? 'reducing' : null;
  if (method === null) return null;
  if (!(account.balance < 0)) return null;

  const horizonMonths = LOAN_HORIZON_YEARS * 12;
  const until = addMonths(today, horizonMonths, Number(today.slice(8, 10)));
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
  const payments: LoanPayment[] = expected
    .filter(item => item.direction === 'in')
    .map(item => ({ date: item.date, amount: item.amount }));

  if (method === 'reducing') {
    const payoff = loanPayoff({ owed: -account.balance, annualRatePercent: rate ?? 0, payments, today, until });
    return { method, payoff, rate: rate ?? 0 };
  }

  // Added at the start: the interest is in what is owed, so the rate is zero here.
  const stated = account.loanMonthlyPayment ?? 0;
  const useStated = payments.length === 0 && stated > 0;
  const statedPayments: LoanPayment[] = useStated
    ? Array.from({ length: horizonMonths }, (_, index) => ({ date: monthsAfter(today, index + 1), amount: stated }))
    : [];
  const payoff = loanPayoff({
    owed: -account.balance,
    annualRatePercent: 0,
    payments: useStated ? statedPayments : payments,
    today,
    until,
  });
  return { method, payoff, statedMonthlyPayment: useStated ? stated : null, figures: figuresOf(account) };
}
