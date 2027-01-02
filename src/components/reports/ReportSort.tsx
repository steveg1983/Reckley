import React from 'react';
import { ArrowDownIcon, ArrowUpIcon } from '../icons';
import { COLUMN_FROM, type NarrowUntil } from './narrowColumns';

/**
 * Putting a report's table in order: press a heading, press it again to turn
 * it round. Where the headings are hidden for want of room, `ReportOrderBy`
 * offers the same orders in a list.
 */
export interface SortColumn<Field extends string> {
  field: Field;
  label: string;
  /** The way round a first press gives: names from A, figures from the largest. */
  first: 'asc' | 'desc';
  /** What each way round is called in the list. */
  asc: string;
  desc: string;
}

export type SortOrder<Field extends string> = `${Field}-${'asc' | 'desc'}`;

export function SortHeading<Field extends string>({
  column,
  sort,
  onSort,
  align = 'right',
  from,
  className,
}: {
  column: SortColumn<Field>;
  sort: SortOrder<NoInfer<Field>>;
  onSort: (next: SortOrder<NoInfer<Field>>) => void;
  align?: 'left' | 'right';
  /** Set for a column drawn only where there is room for it. */
  from?: NarrowUntil;
  className: string;
}): React.JSX.Element {
  const ascending: SortOrder<Field> = `${column.field}-asc`;
  const descending: SortOrder<Field> = `${column.field}-desc`;
  const first = column.first === 'asc' ? ascending : descending;
  const second = column.first === 'asc' ? descending : ascending;
  const chosen = sort === ascending || sort === descending;
  const Arrow = (chosen ? sort : first) === ascending ? ArrowUpIcon : ArrowDownIcon;

  return (
    <th
      scope="col"
      aria-sort={sort === ascending ? 'ascending' : sort === descending ? 'descending' : undefined}
      className={`${from ? COLUMN_FROM[from] : ''} ${className} py-2 text-xs font-semibold uppercase tracking-wider text-gray-500 dark:text-gray-400 ${
        align === 'left' ? 'text-left' : 'text-right'
      }`}
    >
      <button
        type="button"
        onClick={() => onSort(sort === first ? second : first)}
        title={`Order by ${column.label.toLowerCase()}`}
        /* The arrow is on the inner side, so a heading still ends where its figures do. */
        className={`group inline-flex items-center gap-1 uppercase tracking-wider whitespace-nowrap rounded hover:text-gray-900 dark:hover:text-white ${
          align === 'left' ? '' : 'flex-row-reverse'
        } ${chosen ? 'text-gray-900 dark:text-white' : ''}`}
      >
        {column.label}
        <span aria-hidden="true" className={chosen ? '' : 'opacity-0 group-hover:opacity-50 group-focus-visible:opacity-50'}>
          <Arrow size={12} />
        </span>
      </button>
    </th>
  );
}

const LIST_UNTIL: Readonly<Record<NarrowUntil, string>> = { md: 'md:hidden', lg: 'lg:hidden' };

export function ReportOrderBy<Field extends string>({
  columns,
  sort,
  onSort,
  until,
}: {
  columns: readonly SortColumn<Field>[];
  sort: SortOrder<NoInfer<Field>>;
  onSort: (next: SortOrder<NoInfer<Field>>) => void;
  until: NarrowUntil;
}): React.JSX.Element {
  const orders = columns.flatMap(({ field, first, asc, desc }) => {
    const up: { value: SortOrder<Field>; label: string } = { value: `${field}-asc`, label: asc };
    const down: { value: SortOrder<Field>; label: string } = { value: `${field}-desc`, label: desc };
    return first === 'asc' ? [up, down] : [down, up];
  });
  return (
    <label className={`${LIST_UNTIL[until]} flex items-center gap-2 px-4 pb-3 text-sm text-gray-600 dark:text-gray-400`}>
      <span className="whitespace-nowrap">Order by</span>
      <select
        value={sort}
        onChange={event => {
          const next = orders.find(order => order.value === event.target.value);
          if (next) onSort(next.value);
        }}
        className="flex-1 min-w-0 px-3 py-2 rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-900 text-gray-900 dark:text-white"
      >
        {orders.map(order => <option key={order.value} value={order.value}>{order.label}</option>)}
      </select>
    </label>
  );
}
