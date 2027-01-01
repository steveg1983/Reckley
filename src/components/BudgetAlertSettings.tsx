import React from 'react';
import { useNotifications } from '../contexts/NotificationContext';
import { BellIcon, AlertCircleIcon } from './icons';
import { formatDecimal } from '../utils/decimal-format';
import ToggleSwitch from './ui/ToggleSwitch';
import { useBudgetAlertView } from '../hooks/useBudgetAlertView';
import { parseBudgetAlertView } from '../utils/budgetAlerts';
import type { BudgetView } from '../utils/budgetView';

const ALERT_VIEWS: ReadonlyArray<{ value: BudgetView | ''; label: string }> = [
  { value: '', label: 'The same as the Budget page' },
  { value: 'month', label: 'This month' },
  { value: 'toDate', label: 'The year so far' },
  { value: 'period', label: 'The whole year' },
];

export default function BudgetAlertSettings() {
  const { 
    budgetAlertsEnabled, 
    setBudgetAlertsEnabled, 
    alertThreshold, 
    setAlertThreshold 
  } = useNotifications();
  const [alertView, setAlertView] = useBudgetAlertView();

  return (
    <div className="bg-white dark:bg-gray-800 rounded-2xl shadow-lg border border-gray-100 dark:border-gray-700 p-6">
      <div className="flex items-center gap-3 mb-6">
        <BellIcon size={24} className="text-primary" />
        <h2 className="text-xl font-semibold text-theme-heading dark:text-white">Budget Alerts</h2>
      </div>

      <div className="space-y-6">
        {/* Enable/Disable Alerts */}
        <div className="flex items-center justify-between gap-4">
          <div>
            <h3 className="font-medium text-gray-900 dark:text-white">Enable Budget Alerts</h3>
            <p className="text-sm text-gray-600 dark:text-gray-400 mt-1">
              Get notified when you're approaching or exceeding budget limits
            </p>
          </div>
          <ToggleSwitch
            checked={budgetAlertsEnabled}
            onChange={setBudgetAlertsEnabled}
            aria-label="Budget alerts"
          />
        </div>

        {/* Alert Threshold */}
        <div className={`transition-opacity ${budgetAlertsEnabled ? 'opacity-100' : 'opacity-50'}`}>
          <h3 className="font-medium text-gray-900 dark:text-white mb-3">Alert Threshold</h3>
          <p className="text-sm text-gray-600 dark:text-gray-400 mb-4">
            Receive a warning when spending reaches this percentage of your budget
          </p>
          
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <span className="text-sm text-gray-700 dark:text-gray-300">Current threshold</span>
              <span className="text-lg font-semibold text-primary">{alertThreshold}%</span>
            </div>
            
            <input
              type="range"
              aria-label="Budget alert threshold percentage"
              min="50"
              max="95"
              step="5"
              value={alertThreshold}
              onChange={(e) => setAlertThreshold(parseInt(e.target.value))}
              disabled={!budgetAlertsEnabled}
              className="w-full h-2 bg-gray-200 rounded-lg appearance-none cursor-pointer dark:bg-gray-700 disabled:opacity-50 disabled:cursor-not-allowed"
              style={{
                background: budgetAlertsEnabled 
                  ? `linear-gradient(to right, var(--color-primary) 0%, var(--color-primary) ${((alertThreshold - 50) / 45) * 100}%, rgb(229 231 235) ${((alertThreshold - 50) / 45) * 100}%, rgb(229 231 235) 100%)`
                  : undefined
              }}
            />
            
            <div className="flex justify-between text-xs text-gray-500 dark:text-gray-400">
              <span>50%</span>
              <span>70%</span>
              <span>85%</span>
              <span>95%</span>
            </div>
          </div>
        </div>

        <div className={`transition-opacity ${budgetAlertsEnabled ? 'opacity-100' : 'opacity-50'}`}>
          <label htmlFor="budget-alert-view" className="block font-medium text-gray-900 dark:text-white mb-1">
            Warn me about
          </label>
          <p id="budget-alert-view-help" className="text-sm text-gray-600 dark:text-gray-400 mb-3">
            Used by the bell and by your phone. This month sets what you have spent this month against one
            month&rsquo;s share of a yearly budget. A weekly or monthly budget is always about its own week or month.
          </p>
          <select
            id="budget-alert-view"
            aria-describedby="budget-alert-view-help"
            value={alertView ?? ''}
            onChange={event => setAlertView(parseBudgetAlertView(event.target.value))}
            className="w-full sm:w-auto px-3 py-2 text-sm rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-700 text-gray-900 dark:text-white"
          >
            {ALERT_VIEWS.map(option => (
              <option key={option.value} value={option.value}>{option.label}</option>
            ))}
          </select>
        </div>

        {/* Alert Types */}
        <div className={`transition-opacity ${budgetAlertsEnabled ? 'opacity-100' : 'opacity-50'}`}>
          <h3 className="font-medium text-gray-900 dark:text-white mb-3">Alert Types</h3>
          {/* NEUTRAL rows (Design, 24 Aug §7): these describe what the app
              WILL DO at the thresholds — a mechanism, not a condition — and
              were wearing the alert colours as decoration. The colours
              belong to the alerts themselves; the Example panel below shows
              what those look like. */}
          <div className="space-y-3">
            <div className="flex items-start gap-3 p-3 bg-gray-50 dark:bg-gray-700/50 rounded-lg">
              <AlertCircleIcon size={20} className="text-gray-500 dark:text-gray-400 mt-0.5" />
              <div>
                <p className="font-medium text-gray-900 dark:text-white">Warning Alert</p>
                <p className="text-sm text-gray-600 dark:text-gray-400">
                  Triggered when spending reaches {alertThreshold}% of budget
                </p>
              </div>
            </div>

            <div className="flex items-start gap-3 p-3 bg-gray-50 dark:bg-gray-700/50 rounded-lg">
              <AlertCircleIcon size={20} className="text-gray-500 dark:text-gray-400 mt-0.5" />
              <div>
                <p className="font-medium text-gray-900 dark:text-white">Danger Alert</p>
                <p className="text-sm text-gray-600 dark:text-gray-400">
                  Triggered when spending exceeds 100% of budget
                </p>
              </div>
            </div>
          </div>
        </div>

        {/* Example */}
        <div className="mt-6 p-4 bg-gray-50 dark:bg-gray-700/50 rounded-lg">
          <p className="text-sm text-gray-600 dark:text-gray-400">
            <span className="font-medium">Example:</span> If you have a £500 monthly food budget and alerts set to {alertThreshold}%, 
            you'll receive a warning when you've spent £{formatDecimal((500 * alertThreshold) / 100, 0, { group: true })}.
          </p>
        </div>
      </div>
    </div>
  );
}
