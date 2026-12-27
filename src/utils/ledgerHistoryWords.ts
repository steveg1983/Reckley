/**
 * An entry of the ledger's record, in words: what it was, and what is
 * different, before and after.
 *
 * It names every difference a person could have seen on a screen. Where the
 * rows differ only in something the app keeps for itself (the bank's id for a
 * payment, which import a row came from), it says that, because "nothing
 * changed" beside an entry in a record of changes reads as a fault.
 *
 * An account number and a sort code are shown by their last digits only.
 *
 * Pure: names are handed in, and it knows no store.
 */
import type { Account, Transaction } from '../types';
import type { LedgerHistoryAction, LedgerHistoryEntry } from '../types/ledgerHistory';
import { formatCurrency } from './currency-decimal';
import { formatDecimal } from './decimal-format';
import { formatDate } from './dateFormatter';
import { toDecimal } from './decimal';

export interface HistoryNames {
  /** An account of the ledger, open or closed; undefined when it is gone. */
  account: (id: string) => Pick<Account, 'name' | 'currency'> | undefined;
  /** A category's name; undefined when it is gone. */
  category: (id: string) => string | undefined;
}

export interface HistoryChange {
  label: string;
  before: string;
  after: string;
}

export interface HistoryWords {
  /** "Transaction changed". */
  what: string;
  /** What it is called, when that could be read. */
  title: string | null;
  /** What tells it from another of the same name: amount, account, day, category. */
  facts: string[];
  /** Each difference, for a change. */
  changes: HistoryChange[];
  /** Said instead of differences when there are none to show. */
  note: string | null;
}

const NOTHING = 'nothing';
const GONE_ACCOUNT = 'an account that is gone';
const GONE_CATEGORY = 'a category since deleted';

const VERBS: Record<LedgerHistoryAction, string> = { create: 'added', update: 'changed', delete: 'deleted' };

/** The record's own words for the kinds it holds, as a person would say them. */
const KIND_NAMES: ReadonlyMap<string, string> = new Map([
  ['category', 'Category'],
  ['budget', 'Budget'],
  ['goal', 'Goal'],
  ['investment', 'Holding'],
  ['custom_report', 'Report'],
  ['recurring_transaction', 'Repeating transaction']
]);

const TRANSACTION_TYPES: Record<Transaction['type'], string> = {
  income: 'Money in',
  expense: 'Money out',
  transfer: 'Transfer'
};

const words = (value: string | null | undefined): string => (value ?? '').trim() || NOTHING;
const yesNo = (value: boolean): string => (value ? 'Yes' : 'No');
const day = (value: Date | string | null | undefined): string => (value ? formatDate(value) : NOTHING);
const ending = (value: string | undefined): string => (value ? `ending ${value.slice(-4)}` : NOTHING);
const endingPair = (value: string | undefined): string => (value ? `ending ${value.slice(-2)}` : NOTHING);

/** Without the account there is no knowing the currency, so no sign is put on it. */
const money = (value: number | null | undefined, currency: string | undefined): string => {
  if (value === null || value === undefined) return NOTHING;
  return currency ? formatCurrency(value, currency) : formatDecimal(toDecimal(value), 2);
};

/** One thing to compare: when it differs, how each side is said. */
interface Field<T> {
  label: string;
  /** What decides whether it changed. */
  key: (row: T) => string;
  say: (row: T) => string;
}

const said = <T>(label: string, say: (row: T) => string): Field<T> => ({ label, key: say, say });

const differences = <T>(before: T, after: T, fields: readonly Field<T>[]): HistoryChange[] =>
  fields
    .filter(field => field.key(before) !== field.key(after))
    .map(field => ({ label: field.label, before: field.say(before), after: field.say(after) }));

const transactionFields = (names: HistoryNames): Field<Transaction>[] => {
  const account = (id: string | null | undefined): string =>
    id ? names.account(id)?.name ?? GONE_ACCOUNT : NOTHING;
  return [
    said('Description', row => words(row.description)),
    {
      label: 'Amount',
      key: row => toDecimal(row.amount).toString(),
      say: row => money(row.amount, names.account(row.accountId)?.currency)
    },
    said('Date', row => day(row.date)),
    said('Type', row => TRANSACTION_TYPES[row.type]),
    // Two accounts can share a name, so the id decides.
    { label: 'Account', key: row => row.accountId, say: row => account(row.accountId) },
    {
      label: 'Category',
      key: row => row.category ?? '',
      say: row => (row.category ? names.category(row.category) ?? GONE_CATEGORY : NOTHING)
    },
    said('Category confirmed', row => yesNo(row.categoryConfirmed !== false)),
    said('Notes', row => words(row.notes)),
    said('Tags', row => words([...(row.tags ?? [])].join(', '))),
    said('Ticked', row => yesNo(row.cleared === true)),
    said('Reconciled', row => yesNo(row.reconciled === true)),
    said('To review', row => yesNo(row.needsReview === true)),
    said('Split', row => yesNo(row.isSplit === true)),
    { label: 'Transfer account', key: row => row.transferAccountId ?? '', say: row => account(row.transferAccountId) },
    {
      label: 'Linked to its other side',
      key: row => `${row.linkedTransferId ?? ''}/${row.linkedTransferSplitId ?? ''}`,
      say: row => yesNo(Boolean(row.linkedTransferId ?? row.linkedTransferSplitId))
    }
  ];
};

const accountFields = (names: HistoryNames): Field<Account>[] => {
  const figure = (label: string, read: (row: Account) => number | null | undefined): Field<Account> => ({
    label,
    key: row => {
      const value = read(row);
      return value === null || value === undefined ? '' : toDecimal(value).toString();
    },
    say: row => money(read(row), row.currency)
  });
  const plain = (value: number | null | undefined, unit: string): string =>
    value === null || value === undefined ? NOTHING : `${toDecimal(value).toString()}${unit}`;
  return [
    said('Name', row => words(row.name)),
    said('Type', row => row.type.charAt(0).toUpperCase() + row.type.slice(1)),
    said('Currency', row => row.currency),
    said('Institution', row => words(row.institution)),
    said('Open', row => yesNo(row.isActive !== false)),
    figure('Balance', row => row.balance),
    figure('Opening balance', row => row.openingBalance),
    said('Opening date', row => day(row.openingBalanceDate)),
    figure('Bank balance', row => row.bankBalance),
    said('Bank balance date', row => day(row.bankBalanceDate)),
    figure('Last reconciled balance', row => row.lastReconciledBalance),
    said('Last reconciled', row => day(row.lastReconciledDate)),
    said('Notes', row => words(row.notes)),
    { label: 'Sort code', key: row => row.sortCode ?? '', say: row => endingPair(row.sortCode) },
    { label: 'Account number', key: row => row.accountNumber ?? '', say: row => ending(row.accountNumber) },
    figure('Credit limit', row => row.creditLimit),
    said('Low balance warning', row => yesNo(row.lowBalanceAlertEnabled === true)),
    figure('Warn below', row => row.lowBalanceThreshold),
    said('Interest rate', row => plain(row.interestRate, '%')),
    said('How interest is charged', row =>
      row.interestMethod === 'added' ? 'Added at the start' : row.interestMethod === 'reducing' ? 'As it goes' : NOTHING
    ),
    figure('Amount borrowed', row => row.loanAmountBorrowed),
    figure('Monthly payment', row => row.loanMonthlyPayment),
    said('Number of payments', row => plain(row.loanTermMonths, '')),
    said('Archived up to', row => day(row.archiveThroughDate)),
    {
      label: 'Belongs to',
      key: row => row.parentAccountId ?? '',
      say: row => (row.parentAccountId ? names.account(row.parentAccountId)?.name ?? GONE_ACCOUNT : NOTHING)
    },
    {
      label: 'Secured against',
      key: row => [...(row.securedAgainstAccountIds ?? [])].sort().join(),
      say: row => words((row.securedAgainstAccountIds ?? []).map(id => names.account(id)?.name ?? GONE_ACCOUNT).join(', '))
    }
  ];
};

const UNREADABLE = 'The details of this one could not be read.';
const OWN_DETAIL = 'Nothing you would see changed. The app updated a detail it keeps for itself.';

/** The differences of a change, or the sentence that stands in for them. */
const compared = <T>(
  action: LedgerHistoryAction,
  before: T | null,
  after: T | null,
  fields: readonly Field<T>[]
): Pick<HistoryWords, 'changes' | 'note'> => {
  if (action !== 'update') return { changes: [], note: before === null && after === null ? UNREADABLE : null };
  if (before === null || after === null) return { changes: [], note: UNREADABLE };
  const changes = differences(before, after, fields);
  return { changes, note: changes.length === 0 ? OWN_DETAIL : null };
};

export function describeHistoryEntry(entry: LedgerHistoryEntry, names: HistoryNames): HistoryWords {
  const { action, subject } = entry;
  const verb = VERBS[action];

  if (subject.kind === 'transaction') {
    const row = subject.after ?? subject.before;
    const account = row ? names.account(row.accountId) : undefined;
    return {
      what: `Transaction ${verb}`,
      title: row ? words(row.description) : null,
      facts: row
        ? [
            money(row.amount, account?.currency),
            account?.name ?? GONE_ACCOUNT,
            day(row.date),
            ...(row.category ? [names.category(row.category) ?? GONE_CATEGORY] : [])
          ]
        : [],
      ...compared(action, subject.before, subject.after, transactionFields(names))
    };
  }

  if (subject.kind === 'account') {
    const row = subject.after ?? subject.before;
    return {
      what: `Account ${verb}`,
      title: row ? row.name : null,
      facts: [],
      ...compared(action, subject.before, subject.after, accountFields(names))
    };
  }

  const name = subject.after ?? subject.before;
  const renamed = subject.before !== null && subject.after !== null && subject.before !== subject.after;
  return {
    what: `${KIND_NAMES.get(subject.what) ?? 'Something else'} ${verb}`,
    title: name,
    facts: [],
    changes: renamed ? [{ label: 'Name', before: words(subject.before), after: words(subject.after) }] : [],
    // Only the name is read for these, so a change to anything else is said
    // to have happened and not described.
    note:
      name === null ? UNREADABLE : action === 'update' && !renamed ? 'Its settings were changed. Its name was not.' : null
  };
}
