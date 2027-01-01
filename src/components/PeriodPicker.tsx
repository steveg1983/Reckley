import React from 'react';
import { PERIOD_LABELS, type PeriodKey, type UsePeriodResult } from '../hooks/usePeriod';
import { useMediaQuery } from '../hooks/useMediaQuery';
import DatePicker from './common/DatePicker';

const ORDER: PeriodKey[] = [
  'this-month',
  'last-month',
  'tax-year',
  'last-12-full-months',
  'last-12-months',
  'all',
  'custom',
];

/**
 * The shared reporting-period control (pair with usePeriod). Same segmented
 * style as the Accounts page toolbar, so every reporting surface reads the
 * same and MEANS the same.
 *
 * `label` names WHAT this control governs. It is optional only because most
 * surfaces have one period; where a page shows two, six identically-worded
 * buttons twice over is unusable without it — by ear and by keyboard alike.
 *
 * ON A PHONE IT IS A LIST. Seven segments wrapped to three rows there, 138px
 * spent before the first figure; the phone's own picker is one row, and says
 * the window in force just as plainly.
 */
export default function PeriodPicker({ picker, label, beside }: {
  picker: UsePeriodResult;
  label?: string;
  /** What shares the list's row on a phone. The custom dates need a whole row of their own below it. */
  beside?: React.ReactNode;
}): React.JSX.Element {
  const { period, setPeriod, customStart, customEnd, setCustomStart, setCustomEnd } = picker;
  const isPhoneWidth = useMediaQuery('(max-width: 639.98px)');

  return (
    <div
      className="flex w-full flex-wrap items-center gap-2 sm:w-auto sm:gap-3"
      role={label ? 'group' : undefined}
      aria-label={label}
    >
      {isPhoneWidth ? (
        <div className="flex w-full items-center gap-2">
          <select
            value={period}
            onChange={event => {
              const chosen = ORDER.find(key => key === event.target.value);
              if (chosen) setPeriod(chosen);
            }}
            aria-label={label ?? 'Period'}
            className="min-w-0 flex-1 rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 px-3 py-2 text-sm font-medium text-gray-900 dark:text-white"
          >
            {ORDER.map(key => <option key={key} value={key}>{PERIOD_LABELS[key]}</option>)}
          </select>
          {beside}
        </div>
      ) : (
      /* Wraps between a phone and lg, where seven segments need ~620px. */
      <div className="inline-flex flex-wrap rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 p-0.5">
        {ORDER.map(key => (
          <button
            key={key}
            type="button"
            onClick={() => setPeriod(key)}
            // The selection is styling alone otherwise — assistive technology
            // (and tests) need it stated.
            aria-pressed={period === key}
            className={`px-3 py-1.5 text-sm font-medium rounded-md transition-colors whitespace-nowrap ${
              period === key
                // `#2d3a4d`, NOT `blue-600` (Claude Design §7). The dark
                // variant reached for a stock Tailwind blue that appears
                // nowhere in the token set, so the same control had two
                // identities: navy in light, a vivid blue in dark.
                //
                // #2d3a4d is navy-700 — the app's own next step up from
                // #1a2332, and already the answer the floating nav pill gives
                // to this exact question (`dark:bg-[#2d3a4d]`). It is the
                // brand colour lifted off a dark ground, not a different hue.
                ? 'bg-[#1a2332] dark:bg-[#2d3a4d] text-white'
                : 'text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-gray-200'
            }`}
          >
            {PERIOD_LABELS[key]}
          </button>
        ))}
      </div>
      )}

      {period === 'custom' && (
        /* dd/mm/yyyy everywhere — a native date input renders in the
           browser's locale, not the app's. */
        <div className="flex w-full items-center gap-2 sm:w-auto">
          <div className="min-w-0 flex-1 sm:w-36 sm:flex-none">
            <DatePicker
              size="sm"
              value={customStart}
              onChange={setCustomStart}
              aria-label="Custom period start date"
              className="text-sm rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 text-gray-900 dark:text-white"
            />
          </div>
          <span className="text-sm text-gray-500 dark:text-gray-400 max-[359px]:sr-only">to</span>
          <div className="min-w-0 flex-1 sm:w-36 sm:flex-none">
            <DatePicker
              size="sm"
              value={customEnd}
              onChange={setCustomEnd}
              aria-label="Custom period end date"
              className="text-sm rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 text-gray-900 dark:text-white"
            />
          </div>
        </div>
      )}
    </div>
  );
}
