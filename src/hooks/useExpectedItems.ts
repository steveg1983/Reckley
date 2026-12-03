import { useEffect, useMemo } from 'react';
import { useApp } from '../contexts/AppContextSupabase';
import { confirmedRecurringKeys } from '../utils/confirmedRecurring';
import { NOTHING_EXPECTED, selectExpectedItems, type ExpectedItems } from '../utils/expectedItems';
import type { ExpectedPlans } from '../types';
import { compareText } from '../utils/localeFormat';

const NO_PLANS: ExpectedPlans = { items: [], says: [] };

/**
 * The stored half of what is expected (items made by hand, the owner's says
 * about single occurrences) and the verdicts, asked for once by whichever
 * surface needs them first, the #353 lesson (see the Calendar): without the
 * ask the confirmed set is empty and nothing would ever be expected.
 */
export function useExpectedInputs(): {
  confirmedKeys: ReadonlySet<string>;
  plans: ExpectedPlans;
} {
  const {
    suggestionDismissals, suggestionDismissalsStatus, refreshSuggestionDismissals,
    expectedPlans, expectedPlansStatus, refreshExpectedPlans,
  } = useApp();

  useEffect(() => {
    if (suggestionDismissalsStatus === 'idle') void refreshSuggestionDismissals();
  }, [suggestionDismissalsStatus, refreshSuggestionDismissals]);

  useEffect(() => {
    if (expectedPlansStatus === 'idle') void refreshExpectedPlans();
  }, [expectedPlansStatus, refreshExpectedPlans]);

  const confirmedKeys = useMemo(() => confirmedRecurringKeys(suggestionDismissals), [suggestionDismissals]);
  return { confirmedKeys, plans: expectedPlans ?? NO_PLANS };
}

/**
 * What is expected on one account from today to `until`, derived in the
 * browser from the ledger, the stored verdicts and the stored plans: no
 * server, so it answers the same in every edition. Until the verdicts and
 * plans arrive the answer is empty, which the surfaces render as nothing
 * rather than as a claim that nothing is due.
 */
export function useExpectedItems(accountId: string | null | undefined, today: string, until: string): ExpectedItems {
  const { transactions } = useApp();
  const { confirmedKeys, plans } = useExpectedInputs();

  return useMemo(() => {
    if (!accountId) return NOTHING_EXPECTED;
    return selectExpectedItems({
      transactions, confirmedKeys, today, until, accountId, handMade: plans.items, says: plans.says,
      compareLabels: compareText,
    });
  }, [accountId, transactions, confirmedKeys, today, until, plans]);
}
