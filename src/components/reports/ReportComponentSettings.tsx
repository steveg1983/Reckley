import React, { useState } from 'react';
import type { ConfigValue, ReportComponent } from '../../types';
import {
  CHART_SERIES,
  chartSeries,
  rowLimit,
  setsBesideBudgets,
  showsShares,
  SUMMARY_FIGURES,
  summaryFigures,
  TABLE_ORDERS,
  TABLE_ROWS_DEFAULT,
  tableOrder
} from '../../services/reports/componentSettings';

const FIELD = 'w-full px-3 py-2 text-sm bg-white dark:bg-gray-900 border border-gray-300 dark:border-gray-700 rounded-lg';
const LABEL = 'block text-sm text-gray-700 dark:text-gray-300';
const NOTE = 'text-sm text-gray-500 dark:text-gray-400';

type Change = (settings: Record<string, ConfigValue>) => void;

function Tick({ label, checked, onChange }: { label: string; checked: boolean; onChange: (on: boolean) => void }): React.JSX.Element {
  return (
    <label className="flex items-center gap-2 text-sm text-gray-700 dark:text-gray-300 cursor-pointer">
      <input type="checkbox" checked={checked} onChange={event => onChange(event.target.checked)} className="rounded shrink-0" />
      {label}
    </label>
  );
}

/** Holds what is typed, so the box can be emptied on the way to another number. */
function RowsField({ value, onChange }: { value: number; onChange: (rows: number) => void }): React.JSX.Element {
  const [typed, setTyped] = useState(String(value));
  return (
    <label className={LABEL}>
      How many to list
      <input
        type="number"
        min={1}
        value={typed}
        onChange={event => {
          setTyped(event.target.value);
          const rows = rowLimit(event.target.value);
          if (rows !== null) onChange(rows);
        }}
        onBlur={() => setTyped(String(value))}
        className={`${FIELD} mt-1`}
      />
    </label>
  );
}

/** What can be chosen about one block of a custom report. */
export default function ReportComponentSettings({ component, onChange }: {
  component: ReportComponent;
  onChange: Change;
}): React.JSX.Element {
  const { type, config } = component;

  switch (type) {
    case 'summary-stats': {
      const shown: readonly string[] = summaryFigures(config);
      return (
        <fieldset>
          <legend className={LABEL}>Figures to show</legend>
          <div className="mt-2 grid grid-cols-1 sm:grid-cols-2 gap-2">
            {SUMMARY_FIGURES.map(figure => (
              <Tick
                key={figure.key}
                label={figure.label}
                checked={shown.includes(figure.key)}
                onChange={on => onChange({
                  metrics: SUMMARY_FIGURES.map(({ key }) => key)
                    .filter(key => (key === figure.key ? on : shown.includes(key)))
                })}
              />
            ))}
          </div>
          {shown.length === 0 && <p className={`${NOTE} mt-2`}>Tick at least one, or this part of the report will be empty.</p>}
        </fieldset>
      );
    }

    case 'line-chart':
    case 'bar-chart':
      return (
        <label className={LABEL}>
          What to draw, month by month
          <select value={chartSeries(type, config)} onChange={event => onChange({ dataType: event.target.value })} className={`${FIELD} mt-1`}>
            {CHART_SERIES.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
          </select>
        </label>
      );

    case 'pie-chart':
      return (
        <Tick
          label="Show each category’s share as a percentage"
          checked={showsShares(config)}
          onChange={on => onChange({ showPercentages: on })}
        />
      );

    case 'table':
      return (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <label className={LABEL}>
            Order
            <select
              value={TABLE_ORDERS.indexOf(tableOrder(config))}
              onChange={event => {
                const { sortBy, sortOrder } = TABLE_ORDERS[Number(event.target.value)];
                onChange({ sortBy, sortOrder });
              }}
              className={`${FIELD} mt-1`}
            >
              {TABLE_ORDERS.map((order, index) => <option key={order.label} value={index}>{order.label}</option>)}
            </select>
          </label>
          <RowsField value={rowLimit(config.limit) ?? TABLE_ROWS_DEFAULT} onChange={limit => onChange({ limit })} />
        </div>
      );

    case 'text-block':
      return (
        <label className={LABEL}>
          Text
          <textarea
            value={typeof config.content === 'string' ? config.content : ''}
            onChange={event => onChange({ content: event.target.value })}
            rows={4}
            className={`${FIELD} mt-1`}
          />
        </label>
      );

    case 'category-breakdown':
      return (
        <Tick
          label="Show each budget beside what was spent"
          checked={setsBesideBudgets(config)}
          onChange={on => onChange({ comparisonType: on ? 'budget' : 'none' })}
        />
      );

    case 'date-comparison':
      return <p className={NOTE}>Sets the report’s dates beside the same stretch of time before them. There is nothing else to choose.</p>;

    default:
      return <p className={NOTE}>There is nothing to choose for this part of the report.</p>;
  }
}
