import React, { useState } from 'react';
import { useApp } from '../contexts/AppContextSupabase';
import { bumpInvestmentValuation, useUnreadValuation } from '../services/investments/valuationSignal';

/**
 * Said at the top of the page when the figures below may be wrong because
 * something could not be read. What was on screen stays there.
 *
 * One at a time, the wider one first.
 */
export default function LedgerNotice(): React.JSX.Element | null {
  const {
    refreshFailed, unreadAtBoot, refreshAccountsAndTransactions,
    suggestionDismissalsStatus, refreshSuggestionDismissals, expectedPlansStatus, refreshExpectedPlans,
  } = useApp();
  const [trying, setTrying] = useState(false);
  const valuation = useUnreadValuation();
  const ledgerUnread = refreshFailed || unreadAtBoot.includes('splits');
  // What a person confirmed as regular is among the answers to suggestions.
  const answersUnread = suggestionDismissalsStatus === 'error';
  const plansUnread = expectedPlansStatus === 'error';
  const expectedUnread = !ledgerUnread && (answersUnread || plansUnread);

  if (!ledgerUnread && !expectedUnread && valuation === null) return null;

  const busy = ledgerUnread || expectedUnread ? trying : valuation === 'trying';

  const tryAgain = async (): Promise<void> => {
    if (expectedUnread) {
      await Promise.all([answersUnread && refreshSuggestionDismissals(), plansUnread && refreshExpectedPlans()]);
      return;
    }
    if (!ledgerUnread) {
      bumpInvestmentValuation();
      return;
    }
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
        : ledgerUnread
          ? 'The lines of your split payments could not be loaded, so totals by category may be wrong. Nothing has been lost.'
          : expectedUnread
            ? 'Your regular and expected payments could not be loaded, so what is due and your forecasts may be wrong. Nothing has been lost.'
            : 'Your holdings or their prices could not be loaded, so what your investments are worth may be wrong here. Nothing has been lost.'}{' '}
      <button
        type="button"
        onClick={() => void tryAgain()}
        disabled={busy}
        className="font-semibold underline hover:no-underline disabled:opacity-60"
      >
        {busy ? 'Trying…' : 'Try again'}
      </button>
    </div>
  );
}
