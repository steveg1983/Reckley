import React, { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import CrossCurrencyTransferDialog from './CrossCurrencyTransferDialog';
import TransferMatchDialog from './TransferMatchDialog';
import { useApp } from '../contexts/AppContextSupabase';
import { useToast } from '../contexts/ToastContext';
import { useCurrencyDecimal } from '../hooks/useCurrencyDecimal';
import type { Account, Transaction } from '../types';
import {
  crossedCurrencies,
  destinationLegAmount,
  recordConvertedCounterpart,
  type ConfirmedConversion,
} from '../utils/crossCurrencyTransfer';
import { toDecimal } from '../utils/decimal';
import { formatShortDate } from '../utils/dateFormatter';
import { compareNames, formatCount } from '../utils/localeFormat';
import type { OneSidedTransfer } from '../utils/oneSidedTransfers';
import { findTransferCandidates, type TransferCandidate } from '../utils/transferMatch';
import { transferCategoryIdFor } from '../utils/transferRepoint';

const PAGE = 50;

interface Props {
  transfers: readonly OneSidedTransfer[];
  /** Open and closed: an old transfer often faces an account since closed. */
  accounts: readonly Account[];
}

interface Question {
  row: Transaction;
  target: Account;
  candidates: TransferCandidate[];
  /** Null for a closed account: matching rows are linked, none is added. */
  balance: { now: number; after: number | null } | null;
}

/**
 * The transfers with no other side, each with the way to settle it: link the
 * row that is already in the other account, or add one there.
 *
 * Adding moves that account's balance, and the balance of an imported account
 * is usually right already, so the dialog says both figures before anything is
 * written. Nothing here acts on more than one transfer at a time for the same
 * reason.
 */
export default function OneSidedTransfers({ transfers, accounts }: Props): React.JSX.Element {
  const {
    accounts: openAccounts, transactions, categories, addTransaction, updateTransaction,
    deleteTransaction, linkTransferPair, createTransferCounterpart,
  } = useApp();
  const { formatCurrency } = useCurrencyDecimal();
  const { showSuccess, showError } = useToast();
  const [chosenAccounts, setChosenAccounts] = useState<Record<string, string>>({});
  const [question, setQuestion] = useState<Question | null>(null);
  const [conversion, setConversion] = useState<{ from: string; to: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [shown, setShown] = useState(PAGE);
  /** The row whose closed account held nothing that matches. */
  const [closedNoMatch, setClosedNoMatch] = useState<string | null>(null);

  const accountsById = useMemo(() => new Map(accounts.map(a => [a.id, a])), [accounts]);
  const openIds = useMemo(() => new Set(openAccounts.map(a => a.id)), [openAccounts]);
  const choices = useMemo(
    () => [...accounts].sort((a, b) => compareNames(a.name, b.name)),
    [accounts]
  );

  const ask = (row: Transaction, target: Account): void => {
    const isOpen = openIds.has(target.id);
    const candidates = findTransferCandidates(transactions, row, target.id, undefined, {
      accounts: [...accounts],
    }).filter(candidate => candidate.transaction.archived !== true);
    if (!isOpen && candidates.length === 0) {
      setClosedNoMatch(row.id);
      return;
    }
    setClosedNoMatch(null);
    const now = toDecimal(target.balance);
    const crossed = crossedCurrencies([...accounts], row.accountId, target.id);
    setQuestion({
      row,
      target,
      candidates,
      balance: isOpen
        ? { now: now.toNumber(), after: crossed ? null : now.minus(toDecimal(row.amount)).toNumber() }
        : null,
    });
  };

  const close = (): void => {
    setConversion(null);
    setQuestion(null);
  };

  const settle = async (
    row: Transaction,
    write: () => Promise<unknown>,
    done: string
  ): Promise<void> => {
    setBusy(true);
    try {
      await write();
      // Filing ends review, as it does in the editors.
      if (row.needsReview) await updateTransaction(row.id, { needsReview: false });
      showSuccess(done);
      close();
    } catch (error) {
      showError(error);
    } finally {
      setBusy(false);
    }
  };

  const link = (candidateId: string): void => {
    if (!question) return;
    const { row, target } = question;
    void settle(row, () => linkTransferPair(row.id, candidateId), `Linked with ${target.name}.`);
  };

  const create = (): void => {
    if (!question) return;
    const { row, target } = question;
    const crossed = crossedCurrencies([...accounts], row.accountId, target.id);
    if (crossed) {
      setConversion(crossed);
      return;
    }
    void settle(
      row,
      () => createTransferCounterpart(row.id, target.id),
      `The other side was added to ${target.name}.`
    );
  };

  const createConverted = (confirmed: ConfirmedConversion): void => {
    if (!question) return;
    const { row, target } = question;
    void settle(
      row,
      () => recordConvertedCounterpart(
        { addTransaction, updateTransaction, linkTransferPair, deleteTransaction },
        row,
        {
          accountId: target.id,
          category: transferCategoryIdFor(
            categories,
            row.accountId,
            destinationLegAmount(row.amount, confirmed.destinationAmount).toNumber()
          ),
        },
        confirmed
      ),
      `The other side was added to ${target.name}.`
    );
  };

  /** Across currencies the amount that arrived is asked next, so only today's balance is known. */
  const balanceNote = (target: Account, balance: NonNullable<Question['balance']>): string => {
    const now = formatCurrency(balance.now, target.currency);
    return balance.after === null
      ? `${target.name} is at ${now} now. If that is already right, cancel and leave this transfer as it is.`
      : `Adding it takes ${target.name} from ${now} to ${formatCurrency(balance.after, target.currency)}. If the first figure is already right, cancel and leave this transfer as it is.`;
  };

  return (
    <>
      <ul className="mt-4 divide-y divide-line dark:divide-gray-700 border-y border-line dark:border-gray-700">
        {transfers.slice(0, shown).map(({ row, namedAccountId }) => {
          const own = accountsById.get(row.accountId);
          const named = namedAccountId ? accountsById.get(namedAccountId) : undefined;
          const target = named ?? accountsById.get(chosenAccounts[row.id] ?? '');
          return (
            <li key={row.id} className="py-3 flex flex-col sm:flex-row sm:items-center gap-3">
              <div className="min-w-0 flex-1">
                <p className="flex justify-between gap-3 text-body text-gray-900 dark:text-white">
                  {openIds.has(row.accountId) ? (
                    <Link to={`/accounts/${row.accountId}?txn=${row.id}`} className="truncate hover:underline">
                      {row.description}
                    </Link>
                  ) : (
                    <span className="truncate">{row.description}</span>
                  )}
                  <span className="shrink-0 tabular-nums">{formatCurrency(row.amount, own?.currency)}</span>
                </p>
                <p className="text-dense text-gray-500 dark:text-gray-400">
                  {formatShortDate(row.date)}, {own?.name ?? 'an account no longer here'}
                  {named && ` ${row.amount < 0 ? 'to' : 'from'} ${named.name}`}
                </p>
                {closedNoMatch === row.id && target && (
                  <p role="status" className="mt-1 text-dense text-gray-700 dark:text-gray-300">
                    Nothing in {target.name} matches this, and that account is closed. Reopen it
                    from Accounts if you want to add the other side there.
                  </p>
                )}
              </div>
              <div className="flex items-center gap-2 sm:shrink-0">
                {!named && (
                  <select
                    aria-label={`Other account for ${row.description}`}
                    value={chosenAccounts[row.id] ?? ''}
                    onChange={event => {
                      const accountId = event.target.value;
                      setClosedNoMatch(null);
                      setChosenAccounts(previous => ({ ...previous, [row.id]: accountId }));
                    }}
                    className="min-w-0 flex-1 sm:w-44 px-2 py-2 text-dense border border-gray-300 dark:border-gray-600 rounded bg-white dark:bg-gray-700 text-gray-900 dark:text-white"
                  >
                    <option value="">{row.amount < 0 ? 'Went to…' : 'Came from…'}</option>
                    {choices.filter(a => a.id !== row.accountId).map(a => (
                      <option key={a.id} value={a.id}>
                        {a.name}{openIds.has(a.id) ? '' : ' (closed)'}
                      </option>
                    ))}
                  </select>
                )}
                <button
                  type="button"
                  disabled={!target}
                  aria-label={`Find the other side of ${row.description}`}
                  onClick={() => target && ask(row, target)}
                  className="px-3 py-2 text-dense font-medium border border-gray-300 dark:border-gray-600 text-gray-700 dark:text-gray-300 rounded hover:bg-gray-50 dark:hover:bg-gray-700 disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap"
                >
                  Find other side
                </button>
              </div>
            </li>
          );
        })}
      </ul>
      {transfers.length > shown && (
        <button
          type="button"
          onClick={() => setShown(count => count + PAGE)}
          className="mt-3 text-dense font-medium text-gray-700 dark:text-gray-300 hover:underline"
        >
          Show more ({formatCount(transfers.length - shown)} left)
        </button>
      )}

      {question && !conversion && (
        <TransferMatchDialog
          isOpen
          source={question.row}
          sourceAccountName={accountsById.get(question.row.accountId)?.name ?? 'this account'}
          targetAccountName={question.target.name}
          candidates={question.candidates}
          busy={busy}
          onLink={link}
          onCancel={close}
          {...(question.balance ? { onCreate: create } : {})}
          {...(question.balance ? { createNote: balanceNote(question.target, question.balance) } : {})}
        />
      )}
      {question && conversion && (
        <CrossCurrencyTransferDialog
          isOpen
          sourceAmount={question.row.amount}
          sourceCurrency={conversion.from}
          sourceAccountName={accountsById.get(question.row.accountId)?.name ?? 'this account'}
          destinationCurrency={conversion.to}
          destinationAccountName={question.target.name}
          busy={busy}
          onConfirm={createConverted}
          onCancel={() => setConversion(null)}
        />
      )}
    </>
  );
}
