import React from 'react';
import { formatDate } from '../utils/dateFormatter';
import { formatCount } from '../utils/localeFormat';
import type { EnteredRowCandidate, HintRow } from '../utils/enteredRowHints';

/**
 * The review surface's one quiet line on a bank row that may be a payment the
 * person already entered from an expected item (owner, 3 Dec 2026). Which rows
 * get it, and why that is true, is utils/enteredRowHints and
 * hooks/useEnteredRowHints; this only says it.
 *
 * A hint and nothing more: it names the entered row and offers to open it,
 * because only the person can say whether the two are one payment. Nothing is
 * merged, deleted or changed.
 */
export interface EnteredRowHintProps<R extends HintRow> {
  /** Nearest first, as the pairing rule orders them. Never empty. */
  candidates: readonly EnteredRowCandidate<R>[];
  onOpen: (row: R) => void;
  layout?: 'row' | 'card';
}

const dayAndMonth = (date: Date | string): string => formatDate(date, { day: 'numeric', month: 'long' });

export default function EnteredRowHint<R extends HintRow>({
  candidates,
  onOpen,
  layout = 'row',
}: EnteredRowHintProps<R>): React.JSX.Element | null {
  const nearest = candidates[0];
  if (nearest === undefined) return null;
  const on = dayAndMonth(nearest.entered.date);
  const sentence = candidates.length === 1
    ? `This may be the payment you entered on ${on} from an expected item.`
    : `This may be one of ${formatCount(candidates.length)} payments you entered from expected items. The nearest is on ${on}.`;

  return (
    <p
      data-testid="entered-row-hint"
      className={`flex min-w-0 items-center gap-2 font-normal text-gray-700 dark:text-gray-300 ${
        layout === 'card' ? 'flex-wrap text-xs' : 'text-[11px]'
      }`}
    >
      <span className={layout === 'card' ? 'min-w-0' : 'min-w-0 truncate'} title={sentence}>
        {sentence}
      </span>
      <button
        type="button"
        onClick={() => onOpen(nearest.entered)}
        className="shrink-0 font-medium underline underline-offset-2 hover:text-gray-900 dark:hover:text-white"
        title={`Open "${nearest.entered.description}", entered on ${on}, to compare the two. Nothing is changed.`}
      >
        {candidates.length === 1 ? 'Open it' : 'Open the nearest'}
      </button>
    </p>
  );
}
