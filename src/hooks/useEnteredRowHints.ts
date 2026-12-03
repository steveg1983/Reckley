import { useEffect, useMemo, useState } from 'react';
import { dataPort } from '@data';
import { createScopedLogger } from '../loggers/scopedLogger';
import {
  confirmEnteredRowHints,
  findEnteredRowCandidates,
  idsToAsk,
  type EnteredRowCandidate,
  type HintRow,
} from '../utils/enteredRowHints';

const logger = createScopedLogger('useEnteredRowHints');

/** What the data layer said, and about which rows, so a stale answer is never read. */
interface Answer {
  key: string;
  bankFed: ReadonlySet<string>;
}

const NONE = new Map<string, never[]>();

/**
 * Bank rows in review that may be payments already entered from an expected
 * item, keyed by the review row's id (utils/enteredRowHints has the rule).
 *
 * Asks the data layer only while `enabled` (a review surface is open) and only
 * when memory finds at least one pair, and then only about the rows in those
 * pairs. Until the answer arrives, and when the read fails, there are no
 * hints: a hint that might be untrue is worse than none. The failure is
 * logged, never shown.
 */
export function useEnteredRowHints<R extends HintRow>(
  rows: readonly R[],
  enabled: boolean
): ReadonlyMap<string, readonly EnteredRowCandidate<R>[]> {
  const candidates = useMemo(
    () => (enabled ? findEnteredRowCandidates(rows) : new Map<string, EnteredRowCandidate<R>[]>()),
    [rows, enabled]
  );
  const ids = useMemo(() => idsToAsk(candidates), [candidates]);
  const key = ids.join(',');
  const [answer, setAnswer] = useState<Answer | null>(null);

  useEffect(() => {
    if (key === '') return undefined;
    let cancelled = false;
    dataPort.getBankFedTransactionIds(key.split(','))
      .then(fed => {
        if (!cancelled) setAnswer({ key, bankFed: new Set(fed) });
      })
      .catch((error: unknown) => {
        logger.warn('Could not ask which review rows a bank delivered; no entered-row hints shown', error);
        if (!cancelled) setAnswer(null);
      });
    return () => { cancelled = true; };
  }, [key]);

  return useMemo(() => {
    if (key === '' || answer === null || answer.key !== key) return NONE;
    return confirmEnteredRowHints(candidates, answer.bankFed);
  }, [candidates, answer, key]);
}
