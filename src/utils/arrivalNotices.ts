import type { Account, Transaction } from '../types';
import type { NewActivity } from '../hooks/useActivityTracking';
import { toDecimal, type DecimalInstance } from './decimal';
import { ledgerDayOf } from './dayKey';
import { formatCount } from './localeFormat';
import { formatCurrency } from './currency-decimal';
import { buildTransactionRegisterPath } from './transactionDeepLink';

/**
 * What the bell says about rows that have arrived, however they got there:
 * typed, from the bank, from a file.
 *
 * The person's "large payment" amount used to be asked only by the full add
 * form, so a payment the bank sent was never warned about, and a second rule
 * with £500 written into it ignored the amount they had chosen (28 Dec 2026).
 */
export interface LargePaymentRule {
  enabled: boolean;
  /** In `currency`, the one the app is shown in. */
  threshold: number;
  currency: string;
  /** Units of `currency` for one of another, or null when there is no rate. */
  rateOf: (currency: string) => DecimalInstance | null;
}

/** More than this at once is one line, not a line each. */
const MOST_EACH = 3;
/** How far back a payment that came in while the app was shut is still news. */
export const NEWS_DAYS = 31;

const DAY_MS = 24 * 60 * 60 * 1000;
const dayNumber = (row: Pick<Transaction, 'date'>): number => Date.parse(ledgerDayOf(row.date)) / DAY_MS;

const isPayment = (row: Transaction): boolean =>
  row.type === 'expense' && row.amount < 0 && !row.linkedTransferId;

/** Payments recent enough to be news if this browser has not met them. */
export function recentPayments(rows: readonly Transaction[], today: string): Transaction[] {
  const oldest = Date.parse(today) / DAY_MS - NEWS_DAYS;
  return rows.filter((row) => isPayment(row) && dayNumber(row) >= oldest);
}

type AccountsById = ReadonlyMap<string, Pick<Account, 'name' | 'currency'>>;

export function isLargePayment(row: Transaction, accounts: AccountsById, rule: LargePaymentRule): boolean {
  if (!rule.enabled || !isPayment(row)) return false;
  // With no rate there is no answer, and a guess would be a false alarm or a silence.
  const rate = rule.rateOf(accounts.get(row.accountId)?.currency ?? rule.currency);
  return rate !== null && toDecimal(row.amount).abs().times(rate).greaterThanOrEqualTo(toDecimal(rule.threshold));
}

/** The same words and pence, in the same account, on the same day or the next. */
const alreadyHere = (row: Transaction, all: readonly Transaction[]): boolean =>
  all.some((other) =>
    other.id !== row.id
    && other.accountId === row.accountId
    && other.description === row.description
    && toDecimal(other.amount).equals(toDecimal(row.amount))
    && Math.abs(dayNumber(other) - dayNumber(row)) <= 1);

function severalAt(rows: readonly Transaction[], accounts: AccountsById): { where: string; actionUrl: string } {
  const ids = [...new Set(rows.map((row) => row.accountId))];
  const only = ids.length === 1 ? accounts.get(ids[0]) : undefined;
  return only
    ? { where: `In ${only.name}`, actionUrl: `/accounts/${ids[0]}` }
    : { where: `In ${formatCount(ids.length)} accounts`, actionUrl: '/accounts' };
}

/**
 * @param arrived rows not met before
 * @param all     the whole ledger, the arrivals included
 * @param onlyLarge the rows came in while the app was shut: only a large
 *                payment among them is worth a line
 */
export function arrivalNotices(
  arrived: readonly Transaction[],
  all: readonly Transaction[],
  accounts: AccountsById,
  rule: LargePaymentRule,
  onlyLarge = false
): NewActivity[] {
  const line = (row: Transaction, title: string, description: string): NewActivity => ({
    type: 'transaction',
    title,
    description,
    amount: row.amount,
    currency: accounts.get(row.accountId)?.currency,
    // Onto the row itself, in its own account's register, selected and centred.
    // A row with no account cannot be pointed at, and goes to the accounts.
    actionUrl: row.accountId ? buildTransactionRegisterPath(row.accountId, row.id, '') : '/accounts'
  });

  // One row on its own, and not one waiting for review: that is somebody typing.
  // The bank's rows and a file's have their own check for this.
  if (!onlyLarge && arrived.length === 1 && !arrived[0].needsReview && alreadyHere(arrived[0], all)) {
    return [line(
      arrived[0],
      'Possible Duplicate Transaction',
      `${arrived[0].description}: this account already has one for the same amount, within a day`
    )];
  }

  const large = arrived.filter((row) => isLargePayment(row, accounts, rule));
  const rest = onlyLarge ? [] : arrived.filter((row) => !large.includes(row));
  const notices: NewActivity[] = [];

  if (rest.length > MOST_EACH) {
    const { where, actionUrl } = severalAt(rest, accounts);
    notices.push({
      type: 'transaction', title: `${formatCount(rest.length)} New Transactions`, description: where, actionUrl
    });
  } else {
    for (const row of rest) notices.push(line(row, 'New Transaction', row.description));
  }

  if (large.length > MOST_EACH) {
    const { where, actionUrl } = severalAt(large, accounts);
    notices.push({
      type: 'transaction',
      title: `${formatCount(large.length)} Large Payments`,
      description: `${where}, each ${formatCurrency(rule.threshold, rule.currency)} or more`,
      actionUrl
    });
  } else {
    for (const row of large) notices.push(line(row, 'Large Payment', row.description));
  }
  return notices;
}
