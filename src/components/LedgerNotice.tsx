import React, { useState } from 'react';
import { useApp } from '../contexts/AppContextSupabase';

/**
 * Said at the top of the page when the figures below may be wrong because
 * something could not be read. What was on screen stays there.
 *
 * One at a time, the wider one first: a re-read that worked puts both right.
 */
export default function LedgerNotice(): React.JSX.Element | null {
  const { refreshFailed, unreadAtBoot, refreshAccountsAndTransactions } = useApp();
  const [trying, setTrying] = useState(false);
  const splitsUnread = unreadAtBoot.includes('splits');

  if (!refreshFailed && !splitsUnread) return null;

  const tryAgain = async (): Promise<void> => {
    setTrying(true);
    await refreshAccountsAndTransactions();
    setTrying(false);
  };

  return (
    <div
      role="status"
      className="mx-4 mt-4 p-3 rounded-lg border border-line dark:border-gray-700 border-l-[3px] border-l-accent bg-white dark:bg-gray-800 text-body text-gray-800 dark:text-gray-200"
    >
      {refreshFailed
        ? 'Your accounts could not be refreshed, so what you see may be out of date. Nothing has been lost.'
        : 'The lines of your split payments could not be loaded, so totals by category may be wrong. Nothing has been lost.'}{' '}
      <button
        type="button"
        onClick={() => void tryAgain()}
        disabled={trying}
        className="font-semibold underline hover:no-underline disabled:opacity-60"
      >
        {trying ? 'Trying…' : 'Try again'}
      </button>
    </div>
  );
}
