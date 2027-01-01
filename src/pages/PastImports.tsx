import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import PageWrapper from '../components/PageWrapper';
import { dataPort } from '@data';
import { useApp } from '../contexts/AppContextSupabase';
import { useHistoricalAccounts } from '../hooks/useHistoricalAccounts';
import { useToast } from '../contexts/ToastContext';
import type { ImportRun, ImportRunKind } from '../types/undo';
import { reviewImportRun, type ImportRunReview } from '../utils/importRunChanges';
import { formatCurrency } from '../utils/currency-decimal';
import { formatDate } from '../utils/dateFormatter';
import { formatCount } from '../utils/localeFormat';

const sentenceOf = (error: unknown, fallback: string): string =>
  error instanceof Error && error.message.trim() !== '' ? error.message : fallback;

const KIND_NAMES: Record<ImportRunKind, string> = { csv: 'CSV', ofx: 'OFX', qif: 'QIF' };

const rowsWord = (count: number): string => `${formatCount(count)} ${count === 1 ? 'transaction' : 'transactions'}`;

/**
 * Past imports: each statement file brought in, as one thing that can be
 * undone.
 *
 * Owner's rulings, 3 Dec 2026. An import made from now on is recorded as one
 * entry per account it filled. Undoing one is "show them, I choose": the rows
 * nobody has touched since are ticked for removal; rows that have been
 * edited, re-filed, ticked, reconciled or linked are listed apart, each
 * saying what changed, and are left unticked for the person to decide.
 *
 * What is removed goes to the Trash, so an undo can itself be undone.
 *
 * Only imports made since this was built are here: an earlier one was never
 * recorded as one thing, and the page says so instead of showing an empty
 * list that reads as "you have never imported anything".
 */
export default function PastImports(): React.JSX.Element {
  const { accounts, refreshAccountsAndTransactions } = useApp();
  const { showSuccess } = useToast();
  const [runs, setRuns] = useState<ImportRun[]>([]);
  const [loading, setLoading] = useState(true);
  const [problem, setProblem] = useState<string | null>(null);
  const [openRunId, setOpenRunId] = useState<string | null>(null);
  const [review, setReview] = useState<ImportRunReview | null>(null);
  const [chosen, setChosen] = useState<ReadonlySet<string>>(new Set());
  const [working, setWorking] = useState(false);

  const load = useCallback(async (): Promise<void> => {
    try {
      setRuns(await dataPort.listImportRuns());
      setProblem(null);
    } catch (error) {
      setProblem(sentenceOf(error, 'Past imports could not be read.'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  // The app holds open accounts only; a closed one is asked for when a run needs it.
  const needsClosed = useMemo(() => {
    const open = new Set(accounts.map(account => account.id));
    return runs.some(run => !open.has(run.accountId));
  }, [accounts, runs]);
  const everyAccount = useHistoricalAccounts(accounts, needsClosed);
  const accountsById = useMemo(() => new Map(everyAccount.map(account => [account.id, account])), [everyAccount]);

  const close = (): void => {
    setOpenRunId(null);
    setReview(null);
    setChosen(new Set());
  };

  const open = async (run: ImportRun): Promise<void> => {
    setOpenRunId(run.id);
    setReview(null);
    setProblem(null);
    setWorking(true);
    try {
      const rows = await dataPort.listImportRunRows(run.id);
      // A row the bank feed has since taken as its own: removing it tells the
      // feed the payment was deleted, so it is always said and never ticked.
      const fed = new Set(await dataPort.getBankFedTransactionIds(rows.map(row => row.transaction.id)));
      const sorted = reviewImportRun(rows, fed);
      setReview(sorted);
      setChosen(new Set(sorted.untouched.map(row => row.transaction.id)));
    } catch (error) {
      setProblem(sentenceOf(error, 'That import could not be read.'));
      setOpenRunId(null);
    } finally {
      setWorking(false);
    }
  };

  const toggle = (id: string): void => {
    setChosen(current => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const undo = async (run: ImportRun): Promise<void> => {
    setWorking(true);
    setProblem(null);
    try {
      const removed = await dataPort.undoImportRun(run.id, [...chosen]);
      await refreshAccountsAndTransactions();
      close();
      await load();
      showSuccess(`${rowsWord(removed)} moved to the Trash`);
    } catch (error) {
      setProblem(sentenceOf(error, 'The import could not be undone. Nothing was removed.'));
    } finally {
      setWorking(false);
    }
  };

  const quiet =
    'px-3 py-2 text-sm font-medium rounded-lg text-gray-800 dark:text-gray-200 bg-gray-100 dark:bg-gray-700 hover:bg-gray-200 dark:hover:bg-gray-600 disabled:opacity-50';

  return (
    <PageWrapper title="Past imports">
      <div className="space-y-4">
        <p className="text-sm text-gray-700 dark:text-gray-300 max-w-2xl">
          Each statement file you import is listed here and can be undone as one thing. What an undo removes goes to
          the <Link to="/trash" className="underline">Trash</Link>, so it can be put back.
        </p>

        {problem && (
          <p role="alert" className="text-sm text-red-700 dark:text-red-400">
            {problem}
          </p>
        )}

        {loading && <p className="text-sm text-gray-700 dark:text-gray-300">Reading past imports…</p>}

        {!loading && !problem && runs.length === 0 && (
          <div className="bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-xl p-6">
            <p className="font-medium text-gray-900 dark:text-white">No imports are listed yet</p>
            <p className="text-sm text-gray-700 dark:text-gray-300 mt-1">
              Imports are listed from the day this page was added. A file imported before then was not recorded as one
              thing, so it cannot be undone from here; its transactions are in their account as usual.
            </p>
          </div>
        )}

        {runs.length > 0 && (
          <ul className="space-y-2">
            {runs.map(run => {
              const account = accountsById.get(run.accountId);
              const isOpen = openRunId === run.id;
              return (
                <li key={run.id} className="bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-lg p-3">
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                    {/* The words have the row on a phone; the button takes the next. */}
                    <div className="min-w-0 basis-full sm:basis-0 sm:flex-1">
                      <p className="text-sm font-medium text-gray-900 dark:text-white break-words sm:truncate">
                        {run.fileName ?? `A ${KIND_NAMES[run.kind]} file`}
                      </p>
                      <p className="text-xs text-gray-600 dark:text-gray-400">
                        {KIND_NAMES[run.kind]} · imported {formatDate(run.createdAt)} into{' '}
                        {account ? `${account.name}${accounts.includes(account) ? '' : ' (closed)'}` : 'an account that is closed or gone'} · {rowsWord(run.rowsInLedger)} still
                        in the account
                        {run.rowsInTrash > 0 ? ` · ${formatCount(run.rowsInTrash)} in the Trash` : ''}
                        {run.undoneAt ? ` · undone ${formatDate(run.undoneAt)}` : ''}
                      </p>
                    </div>
                    {run.rowsInLedger > 0 && !isOpen && (
                      <button type="button" onClick={() => void open(run)} disabled={working} className={quiet}>
                        Undo this import…
                      </button>
                    )}
                    {isOpen && (
                      <button type="button" onClick={close} disabled={working} className={quiet}>
                        Close
                      </button>
                    )}
                  </div>

                  {isOpen && review === null && (
                    <p className="mt-3 text-sm text-gray-700 dark:text-gray-300">Reading its transactions…</p>
                  )}

                  {isOpen && review !== null && (
                    <div className="mt-3 space-y-4 border-t border-gray-200 dark:border-gray-700 pt-3">
                      {review.untouched.length > 0 && (
                        <fieldset>
                          <legend className="text-sm font-medium text-gray-900 dark:text-white">
                            Not changed since they were imported ({formatCount(review.untouched.length)})
                          </legend>
                          <ul className="mt-2 space-y-1">
                            {review.untouched.map(({ transaction }) => (
                              <li key={transaction.id}>
                                <label className="flex items-start sm:items-center gap-3 text-sm text-gray-800 dark:text-gray-200">
                                  <input
                                    type="checkbox"
                                    checked={chosen.has(transaction.id)}
                                    onChange={() => toggle(transaction.id)}
                                    className="rounded"
                                  />
                                  <span className="min-w-0 flex-1 sm:flex sm:gap-3">
                                    <span className="block sm:w-24 shrink-0 text-gray-600 dark:text-gray-400">{formatDate(transaction.date)}</span>
                                    <span className="block min-w-0 sm:flex-1 break-words sm:truncate">{transaction.description}</span>
                                  </span>
                                  <span className="tabular-nums">{formatCurrency(transaction.amount, account?.currency)}</span>
                                </label>
                              </li>
                            ))}
                          </ul>
                        </fieldset>
                      )}

                      {review.changed.length > 0 && (
                        <fieldset>
                          <legend className="text-sm font-medium text-gray-900 dark:text-white">
                            Changed since they were imported ({formatCount(review.changed.length)})
                          </legend>
                          <p className="text-sm text-gray-700 dark:text-gray-300 mt-1">
                            These are left out unless you tick them. Each says what has changed.
                          </p>
                          <ul className="mt-2 space-y-2">
                            {review.changed.map(({ row, changes }) => (
                              <li key={row.transaction.id}>
                                <label className="flex items-start gap-3 text-sm text-gray-800 dark:text-gray-200">
                                  <input
                                    type="checkbox"
                                    checked={chosen.has(row.transaction.id)}
                                    onChange={() => toggle(row.transaction.id)}
                                    className="rounded mt-0.5"
                                  />
                                  <span className="min-w-0 flex-1 sm:flex sm:gap-3">
                                    <span className="block sm:w-24 shrink-0 text-gray-600 dark:text-gray-400">{formatDate(row.transaction.date)}</span>
                                    <span className="block min-w-0 sm:flex-1">
                                      <span className="block break-words sm:truncate">{row.transaction.description}</span>
                                      <span className="block text-xs text-gray-600 dark:text-gray-400">{changes.join(', ')}</span>
                                    </span>
                                  </span>
                                  <span className="tabular-nums">{formatCurrency(row.transaction.amount, account?.currency)}</span>
                                </label>
                              </li>
                            ))}
                          </ul>
                        </fieldset>
                      )}

                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <p className="text-sm text-gray-700 dark:text-gray-300">
                          {chosen.size === 0
                            ? 'Nothing is ticked, so nothing would be removed.'
                            : `${rowsWord(chosen.size)} will move to the Trash, and ${account ? account.name : 'the account'}’s balance will change by what they add up to.`}
                        </p>
                        <button
                          type="button"
                          onClick={() => void undo(run)}
                          disabled={working || chosen.size === 0}
                          className="px-4 py-2 text-sm font-medium rounded-lg bg-[#1a2332] text-white hover:bg-[#2d3a4d] disabled:opacity-50"
                        >
                          {working ? 'Removing…' : `Move ${rowsWord(chosen.size)} to the Trash`}
                        </button>
                      </div>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </PageWrapper>
  );
}
