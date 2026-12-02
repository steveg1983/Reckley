import React from 'react';
import DatePicker from '../common/DatePicker';
import { EXPECTED_REPEATS } from '../../utils/expectedRepeat';
import type { ExpectedRepeat } from '../../types';

/**
 * How an expected item repeats, and when it stops (owner, 2 Dec 2026). One
 * control for every form that makes or edits an expected item, so the seven
 * choices read the same everywhere. The end date is offered only once there
 * is something to end.
 */
export interface ExpectedRepeatFieldsProps {
  idPrefix: string;
  repeats: ExpectedRepeat;
  endsOn: string;
  onRepeatsChange: (repeats: ExpectedRepeat) => void;
  onEndsOnChange: (endsOn: string) => void;
  /** Said under the end date when it is at fault. */
  endsError?: string | null;
  compact?: boolean;
}

export default function ExpectedRepeatFields({
  idPrefix,
  repeats,
  endsOn,
  onRepeatsChange,
  onEndsOnChange,
  endsError = null,
  compact = false,
}: ExpectedRepeatFieldsProps): React.JSX.Element {
  const labelClass = compact
    ? 'text-xs text-gray-500 dark:text-gray-400 mb-0.5 block'
    : 'block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1';
  const fieldClass = compact
    ? 'w-full px-2.5 py-1.5 h-auto sm:h-[32px] text-xs bg-white dark:bg-gray-700 border border-gray-300 dark:border-gray-600 rounded-lg dark:text-white'
    : 'w-full px-3 py-3 sm:py-2 text-base sm:text-sm bg-white dark:bg-gray-700 border-2 border-gray-300 dark:border-gray-500 rounded-lg dark:text-white min-h-[48px] sm:min-h-[auto]';
  const endsErrorId = `${idPrefix}-ends-error`;

  return (
    <div className={compact ? 'flex flex-wrap items-end gap-3' : 'grid grid-cols-1 sm:grid-cols-2 gap-3'}>
      <div className={compact ? 'w-full sm:w-[170px]' : undefined}>
        <label htmlFor={`${idPrefix}-repeats`} className={labelClass}>Repeats</label>
        <select
          id={`${idPrefix}-repeats`}
          value={repeats}
          onChange={event => {
            const next = EXPECTED_REPEATS.find(choice => choice.value === event.target.value);
            if (next) onRepeatsChange(next.value);
          }}
          className={fieldClass}
        >
          {EXPECTED_REPEATS.map(choice => (
            <option key={choice.value} value={choice.value}>{choice.label}</option>
          ))}
        </select>
      </div>
      {repeats !== 'none' && (
        <div className={compact ? 'w-full sm:w-[150px]' : undefined}>
          <label htmlFor={`${idPrefix}-ends`} className={labelClass}>Ends (optional)</label>
          <DatePicker
            id={`${idPrefix}-ends`}
            value={endsOn}
            onChange={onEndsOnChange}
            aria-invalid={endsError ? true : undefined}
            aria-describedby={endsError ? endsErrorId : undefined}
            className={compact
              ? 'h-auto sm:h-[32px] bg-white dark:bg-gray-700 border border-gray-300 dark:border-gray-600 rounded-lg dark:text-white text-xs'
              : 'text-base sm:text-sm bg-white dark:bg-gray-700 border-2 border-gray-300 dark:border-gray-500 rounded-lg dark:text-white min-h-[48px] sm:min-h-[auto]'}
          />
          {endsError && (
            <p id={endsErrorId} role="alert" className="mt-1 text-xs text-red-600 dark:text-red-400">{endsError}</p>
          )}
        </div>
      )}
    </div>
  );
}
