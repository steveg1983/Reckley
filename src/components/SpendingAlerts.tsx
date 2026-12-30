import React, { useEffect } from 'react';
import { Link } from 'react-router-dom';
import { useNotifications } from '../contexts/NotificationContext';
import { useCurrencyDecimal } from '../hooks/useCurrencyDecimal';
import { useMutedBudgets } from '../hooks/useMutedBudgets';
import { bandOf } from '../utils/budgetAlerts';
import { formatDecimal } from '../utils/decimal-format';
import { AlertCircleIcon, BellOffIcon } from './icons';

/** One budget over the stretch its warnings are about. */
export interface WarnableBudget {
  id: string;
  label: string;
  /** "Monthly · 1 – 31 Dec 2026": the days the figures cover. */
  caption: string;
  allowance: number;
  spent: number;
  remaining: number;
  percentage: number;
}

/**
 * What this panel used to keep in the browser: alerts that quoted spending, and
 * settings nothing else read. Neither is read any more, so neither is left.
 */
const ABANDONED_KEYS = ['spending-alerts', 'alert-configs'] as const;

/**
 * The budgets that have reached the warning point, and the way to silence one.
 *
 * It is HANDED figures from the evaluation the cards above it use, over the
 * stretch chosen for warnings in Settings; each says which days it is about. There is one threshold, in Settings, and one list of silenced budgets;
 * the bell and the phone obey both (utils/budgetAlerts).
 */
export default function SpendingAlerts({ budgets }: { budgets: readonly WarnableBudget[] }): React.JSX.Element {
  const { alertThreshold, budgetAlertsEnabled } = useNotifications();
  const { formatCurrency } = useCurrencyDecimal();
  const [muted, setMuted] = useMutedBudgets();

  useEffect(() => {
    ABANDONED_KEYS.forEach(key => localStorage.removeItem(key));
  }, []);

  const reached = budgets
    .filter(budget => !muted.has(budget.id) && bandOf(budget.percentage, alertThreshold) !== null)
    .sort((a, b) => b.percentage - a.percentage);
  const silenced = budgets.filter(budget => muted.has(budget.id));

  return (
    <div className="space-y-4">
      <p className="text-sm text-gray-600 dark:text-gray-400">
        {budgetAlertsEnabled
          ? `Opening this page puts a notice in the bell when a budget reaches ${alertThreshold}%, and another at 100%.`
          : 'Budget alerts are switched off, so nothing is put in the bell.'}{' '}
        <Link to="/settings/app" className="underline hover:no-underline">Change this in Settings</Link>
      </p>

      {reached.length === 0 ? (
        <p className="text-sm text-gray-600 dark:text-gray-400">
          {silenced.length > 0
            ? `No other budget has reached ${alertThreshold}%.`
            : `No budget has reached ${alertThreshold}%.`}
        </p>
      ) : (
        <ul className="divide-y divide-gray-100 dark:divide-gray-700">
          {reached.map(budget => {
            const over = bandOf(budget.percentage, alertThreshold) === 'over';
            return (
              <li key={budget.id} className="flex items-start gap-3 py-3">
                <AlertCircleIcon
                  size={20}
                  className={`mt-0.5 shrink-0 ${over ? 'text-red-600 dark:text-red-400' : 'text-amber-600 dark:text-amber-400'}`}
                />
                <div className="flex-1 min-w-0">
                  <p className="font-medium text-gray-900 dark:text-white">
                    {budget.label}: {formatDecimal(budget.percentage, 0)}% used
                  </p>
                  <p className="text-sm text-gray-600 dark:text-gray-400">
                    {formatCurrency(budget.spent)} of {formatCurrency(budget.allowance)},{' '}
                    {budget.remaining < 0
                      ? `${formatCurrency(Math.abs(budget.remaining))} over`
                      : `${formatCurrency(budget.remaining)} left`}
                  </p>
                  <p className="text-xs text-gray-500 dark:text-gray-400">{budget.caption}</p>
                </div>
                <button
                  type="button"
                  onClick={() => setMuted(budget.id, true)}
                  aria-label={`Mute ${budget.label}`}
                  className="px-3 py-2 text-sm text-gray-700 dark:text-gray-300 hover:text-gray-900 dark:hover:text-white"
                >
                  Mute
                </button>
              </li>
            );
          })}
        </ul>
      )}

      {silenced.length > 0 && (
        <div className="bg-gray-50 dark:bg-gray-700/50 rounded-lg p-4">
          <p className="flex items-center gap-2 text-sm font-medium text-gray-700 dark:text-gray-300">
            <BellOffIcon size={16} className="text-gray-500 dark:text-gray-400" />
            Muted, so there are no warnings about these
          </p>
          <ul>
            {silenced.map(budget => (
              <li key={budget.id} className="flex items-center justify-between gap-3 text-sm text-gray-700 dark:text-gray-300">
                <span className="min-w-0">{budget.label}: {formatDecimal(budget.percentage, 0)}% used</span>
                <button
                  type="button"
                  onClick={() => setMuted(budget.id, false)}
                  aria-label={`Unmute ${budget.label}`}
                  className="px-3 py-2 hover:text-gray-900 dark:hover:text-white"
                >
                  Unmute
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
