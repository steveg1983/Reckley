import React, { useCallback, useEffect, useMemo, useState } from 'react';
import PageWrapper from '../components/PageWrapper';
import { dataPort } from '@data';
import { useApp } from '../contexts/AppContextSupabase';
import { useHistoricalAccounts } from '../hooks/useHistoricalAccounts';
import { useToast } from '../contexts/ToastContext';
import { TRASH_KEEPS_DAYS, trashExpiryOf, type TrashEntry } from '../types/undo';
import { formatCurrency } from '../utils/currency-decimal';
import { formatDate } from '../utils/dateFormatter';
import { formatCount } from '../utils/localeFormat';

const sentenceOf = (error: unknown, fallback: string): string =>
  error instanceof Error && error.message.trim() !== '' ? error.message : fallback;

/**
 * The Trash: every transaction deleted by hand in the last thirty days.
 *
 * Owner's ruling, 3 Dec 2026. A deleted transaction is kept, whole, with its
 * split lines (and, in the cloud, its attached files) and can be put back
 * exactly as it was: same balance effect, same tick and reconciled state,
 * its transfer linked again when the other side is still there. After thirty
 * days it is removed for good.
 *
 * Nothing here is in a balance. That is said at the top, because a list of
 * amounts on a finance screen is otherwise read as money.
 *
 * Putting one back, or removing one for good, each takes one press and a
 * second to confirm only for the one that cannot be reversed.
 */
export default function Trash(): React.JSX.Element {
  const { accounts, refreshAccountsAndTransactions } = useApp();
  const { showSuccess } = useToast();
  const [entries, setEntries] = useState<TrashEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [confirming, setConfirming] = useState<string | null>(null);

  const load = useCallback(async (): Promise<void> => {
    try {
      setEntries(await dataPort.listTrash());
      setProblem(null);
    } catch (error) {
      setProblem(sentenceOf(error, 'The Trash could not be read.'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  // The app holds open accounts only; a closed one is asked for when an entry needs it.
  const needsClosed = useMemo(() => {
    const open = new Set(accounts.map(account => account.id));
    return entries.some(entry => !open.has(entry.accountId));
  }, [accounts, entries]);
  const everyAccount = useHistoricalAccounts(accounts, needsClosed);
  const accountsById = useMemo(() => new Map(everyAccount.map(account => [account.id, account])), [everyAccount]);

  const putBack = async (entry: TrashEntry): Promise<void> => {
    setBusy(entry.id);
    setProblem(null);
    try {
      await dataPort.restoreFromTrash(entry.id);
      setEntries(current => current.filter(other => other.id !== entry.id));
      // The ledger and its balances changed underneath every other screen.
      await refreshAccountsAndTransactions();
      const account = accountsById.get(entry.accountId);
      showSuccess(account ? `Put back in ${account.name}` : 'Put back');
    } catch (error) {
      setProblem(sentenceOf(error, 'The transaction could not be put back.'));
    } finally {
      setBusy(null);
    }
  };

  const removeForGood = async (ids: readonly string[] | undefined): Promise<void> => {
    setBusy(ids === undefined ? 'all' : ids[0]);
    setProblem(null);
    try {
      await dataPort.emptyTrash(ids);
      setEntries(current => (ids === undefined ? [] : current.filter(entry => !ids.includes(entry.id))));
    } catch (error) {
      setProblem(sentenceOf(error, 'The Trash could not be emptied.'));
    } finally {
      setBusy(null);
      setConfirming(null);
    }
  };

  const quiet =
    'px-3 py-2 text-sm font-medium rounded-lg text-gray-800 dark:text-gray-200 bg-gray-100 dark:bg-gray-700 hover:bg-gray-200 dark:hover:bg-gray-600 disabled:opacity-50';

  return (
    <PageWrapper title="Trash">
      <div className="space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <p className="text-sm text-gray-700 dark:text-gray-300 max-w-2xl">
            A transaction you delete is kept here for {formatCount(TRASH_KEEPS_DAYS)} days and can be put back
            exactly as it was. Nothing here is counted in any balance.
          </p>
          {entries.length > 0 &&
            (confirming === 'all' ? (
              <div className="flex items-center gap-2" role="group" aria-label="Empty the Trash?">
                <span className="text-sm text-gray-700 dark:text-gray-300">
                  Remove {entries.length === 1 ? 'it' : `all ${formatCount(entries.length)}`} for good?
                </span>
                <button type="button" onClick={() => void removeForGood(undefined)} disabled={busy !== null} className={`${quiet} text-red-700 dark:text-red-400`}>
                  {busy === 'all' ? 'Emptying…' : 'Yes, empty it'}
                </button>
                <button type="button" onClick={() => setConfirming(null)} disabled={busy !== null} className={quiet}>
                  Keep them
                </button>
              </div>
            ) : (
              <button type="button" onClick={() => setConfirming('all')} disabled={busy !== null} className={quiet}>
                Empty the Trash
              </button>
            ))}
        </div>

        {problem && (
          <p role="alert" className="text-sm text-red-700 dark:text-red-400">
            {problem}
          </p>
        )}

        {loading && <p className="text-sm text-gray-700 dark:text-gray-300">Reading the Trash…</p>}

        {!loading && !problem && entries.length === 0 && (
          <div className="bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-xl p-6">
            <p className="font-medium text-gray-900 dark:text-white">The Trash is empty</p>
            <p className="text-sm text-gray-700 dark:text-gray-300 mt-1">
              Nothing has been deleted in the last {formatCount(TRASH_KEEPS_DAYS)} days.
            </p>
          </div>
        )}

        {entries.length > 0 && (
          <ul className="space-y-2">
            {entries.map(entry => {
              const account = accountsById.get(entry.accountId);
              const facts = [
                account ? `${account.name}${accounts.includes(account) ? '' : ' (closed)'}` : 'an account that is closed or gone',
                `deleted ${formatDate(entry.deletedAt)}`,
                `kept until ${formatDate(trashExpiryOf(entry.deletedAt))}`,
                ...(entry.splitCount > 0 ? [`${formatCount(entry.splitCount)} split lines`] : []),
                ...(entry.counterpartId ? ['one side of a transfer'] : []),
                ...(entry.importRunId ? ['removed by undoing an import'] : [])
              ];
              return (
                <li
                  key={entry.id}
                  className="bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-lg p-3"
                >
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium text-gray-900 dark:text-white break-words sm:truncate">
                        {entry.transaction.description}
                      </p>
                      <p className="text-xs text-gray-600 dark:text-gray-400">
                        {formatDate(entry.transaction.date)} · {facts.join(' · ')}
                      </p>
                    </div>
                    <span className="text-sm tabular-nums text-gray-900 dark:text-white">
                      {formatCurrency(entry.transaction.amount, account?.currency)}
                    </span>
                    {confirming === entry.id ? (
                      <div className="flex items-center gap-2 w-full sm:w-auto" role="group" aria-label={`Remove ${entry.transaction.description} for good?`}>
                        <span className="text-sm text-gray-700 dark:text-gray-300">Remove for good?</span>
                        <button type="button" onClick={() => void removeForGood([entry.id])} disabled={busy !== null} className={`${quiet} text-red-700 dark:text-red-400`}>
                          {busy === entry.id ? 'Removing…' : 'Yes, remove'}
                        </button>
                        <button type="button" onClick={() => setConfirming(null)} disabled={busy !== null} className={quiet}>
                          Keep
                        </button>
                      </div>
                    ) : (
                      /* A line of their own on a phone: beside the words
                         they left a short name one letter wide. */
                      <div className="flex items-center gap-2 w-full sm:w-auto">
                        <button
                          type="button"
                          onClick={() => void putBack(entry)}
                          disabled={busy !== null}
                          className="px-3 py-2 text-sm font-medium rounded-lg bg-[#1a2332] text-white hover:bg-[#2d3a4d] disabled:opacity-50"
                          aria-label={`Put back ${entry.transaction.description}`}
                        >
                          {busy === entry.id ? 'Putting back…' : 'Put back'}
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirming(entry.id)}
                          disabled={busy !== null}
                          className={quiet}
                          aria-label={`Remove ${entry.transaction.description} for good`}
                        >
                          Remove for good
                        </button>
                      </div>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </PageWrapper>
  );
}
