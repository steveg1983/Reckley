import { useEffect, useMemo } from 'react';
import { useApp } from '../contexts/AppContextSupabase';
import { confirmedRecurringKeys } from '../utils/confirmedRecurring';
import { selectExpectedItems, type ExpectedItems } from '../utils/expectedItems';

/**
 * What is expected on one account from today to `until`, derived in the
 * browser from the ledger and the stored verdicts: no server, so it answers
 * the same in every edition.
 *
 * The verdicts are lazy-loaded and a reader must ASK for them (the #353
 * lesson, see the Calendar): without the ask the confirmed set is empty and
 * nothing would ever be expected. Until they arrive the answer is empty, which
 * the surfaces render as nothing rather than as a claim that nothing is due.
 */
export function useExpectedItems(accountId: string | null | undefined, today: string, until: string): ExpectedItems {
  const {
    transactions, suggestionDismissals, suggestionDismissalsStatus, refreshSuggestionDismissals,
  } = useApp();

  useEffect(() => {
    if (suggestionDismissalsStatus === 'idle') void refreshSuggestionDismissals();
  }, [suggestionDismissalsStatus, refreshSuggestionDismissals]);

  const confirmedKeys = useMemo(() => confirmedRecurringKeys(suggestionDismissals), [suggestionDismissals]);

  return useMemo(() => {
    if (!accountId) return { expected: [], dropped: [], patternCount: 0 };
    return selectExpectedItems({ transactions, confirmedKeys, today, until, accountId });
  }, [accountId, transactions, confirmedKeys, today, until]);
}
