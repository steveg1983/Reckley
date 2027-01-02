import React, { useMemo, useRef, useState } from 'react';
import { ResponsiveContainer, PieChart as RechartsPieChart, Pie, Cell, Tooltip, Legend } from 'recharts';
import { useCurrencyDecimal } from '../../hooks/useCurrencyDecimal';
import { useReportDataset } from '../../hooks/useReportDataset';
import { useReportAccountSelection } from '../../hooks/useReportAccountSelection';
import ReportAccountMultiSelect from '../../components/reports/ReportAccountMultiSelect';
import ReportDrillModal, { type ReportDrillTarget } from '../../components/reports/ReportDrillModal';
import ReportExportBar from '../../components/reports/ReportExportBar';
import UncategorisedReviewBand from '../../components/reports/UncategorisedReviewBand';
import { computeExpenseCategoryNetTotals } from '../../utils/categoryNetting';
import { toDecimal } from '../../utils/decimal';
import { formatDecimal } from '../../utils/decimal-format';
import { ARRIVAL_ROW_CLASS, useArrivalRowFocus } from '../../hooks/useArrivalFocus';
import { PERIOD_LABELS } from '../../hooks/usePeriod';
import type { ReportViewProps } from './types';
import { capSeriesWithRemainder, categoricalColor, useCategoricalRamp, useChartTooltipStyle, useChartTooltipItemStyle } from '../../components/charts/chartColors';
import { legendText } from '../../components/charts/ChartLegendText';
import { formatCount } from '../../utils/localeFormat';
import { NarrowLine } from '../../components/reports/NarrowLine';
import { BreakableName } from '../../components/common/BreakableName';
import { COLUMN_FROM, NAME_WRAPS } from '../../components/reports/narrowColumns';
import { ReportOrderBy, SortHeading, type SortColumn } from '../../components/reports/ReportSort';
import { buildSpendingGroups, sortSpendingGroups, type SpendingGroup, type SpendingLine } from '../../utils/spendingByGroup';
import { useViewChoice, useViewSwitch } from '../../hooks/useViewChoice';
import { CATEGORY_REPORT_DETAIL, CATEGORY_REPORT_ORDER } from '../../utils/viewChoices';

/**
 * "Spending by category" — where the money went, under the person's own groups.
 *
 * Money's netting semantics throughout (utils/categoryNetting): a row belongs
 * to a category's spend because of the CATEGORY's direction, never the
 * money's, so a refund filed against an expense category reduces that
 * category instead of appearing as income. Every slice and every row clicks
 * through to the transactions behind it.
 */

type CategoryField = 'name' | 'count' | 'share' | 'total';
const COLUMNS: Readonly<Record<CategoryField, SortColumn<CategoryField>>> = {
  name: { field: 'name', label: 'Category', first: 'asc', asc: 'Category, A to Z', desc: 'Category, Z to A' },
  count: { field: 'count', label: 'Transactions', first: 'desc', asc: 'Fewest transactions', desc: 'Most transactions' },
  share: { field: 'share', label: 'Share', first: 'desc', asc: 'Smallest share', desc: 'Largest share' },
  total: { field: 'total', label: 'Spent', first: 'desc', asc: 'Least spent', desc: 'Most spent' },
};

export default function SpendingByCategoryReport({ picker, focus }: ReportViewProps): React.JSX.Element {
  // The shared ramp — five per theme, and the ring draws exactly five slices
  // (capSeriesWithRemainder), so no slice ever repeats a colour. This chart
  // used to draw eight with no remainder: a CLOSED ring showing roughly half
  // the period's total, with three colours repeated (Design, 23 Aug §3).
  const ramp = useCategoricalRamp();
  const selection = useReportAccountSelection();
  // A slice clicked on the Dashboard's Expense Categories card names a
  // category; its row in the ranked table below is highlighted and scrolled to,
  // where the share, the count and the way into its transactions all are.
  const categoryFocus = useArrivalRowFocus(focus);
  const { everyAccount, categories, rows, flows, convert } = useReportDataset(picker, selection.scope);
  const { formatCurrency } = useCurrencyDecimal();
  // Recharts' default tooltip is black-on-white whatever the mode.
  const chartTooltipStyle = useChartTooltipStyle();
  const chartTooltipItemStyle = useChartTooltipItemStyle();
  const [drill, setDrill] = useState<ReportDrillTarget | null>(null);
  const chartRef = useRef<HTMLDivElement>(null);

  // Shared implementation — the same totals the Dashboard widget and the PDF
  // export use, so the three can never drift.
  const totals = useMemo(
    () => computeExpenseCategoryNetTotals(rows, categories, convert),
    [rows, categories, convert]
  );

  const [sort, setSort] = useViewChoice(CATEGORY_REPORT_ORDER);
  const [showDetail, setShowDetail] = useViewSwitch(CATEGORY_REPORT_DETAIL);
  const groups = useMemo(
    () => buildSpendingGroups(flows.expenseRows, categories, convert),
    [flows.expenseRows, categories, convert]
  );
  const listed = useMemo(() => sortSpendingGroups(groups, sort), [groups, sort]);

  // The datum field is `categoryId`, NOT `key`: recharts spreads datum fields
  // onto React elements and a `key` field collides with React's reserved prop,
  // silently breaking sector rendering. The remainder slice has no categoryId
  // — clicking it drills into the folded categories together (see below).
  const pieData = useMemo(
    () =>
      capSeriesWithRemainder(
        totals,
        entry => entry.value,
        entry => entry.name,
        'categories'
      ).map(({ name, value, source }) => ({ categoryId: source?.key, name, value })),
    [totals]
  );

  const drillInto = (categoryIds: readonly string[], name: string, value: number): void => {
    setDrill({
      title: `${name} — ${PERIOD_LABELS[picker.period]}`,
      bucket: 'expense',
      rows: flows.expenseRows.filter(t => categoryIds.includes(t.category)),
      total: value,
    });
  };

  // The remainder is still a slice of real money, so it still answers a click
  // ("click a slice for the transactions behind it" is the card's promise):
  // the drill holds every FOLDED category's rows together — the categories in
  // `totals` beyond the shown four, not every unshown row (a category netted
  // to zero by refunds is listed nowhere and belongs behind no slice).
  const drillIntoRemainder = (name: string, value: number): void => {
    const shown = new Set(pieData.map(d => d.categoryId).filter(Boolean));
    const folded = new Set(totals.map(t => t.key).filter(key => !shown.has(key)));
    setDrill({
      title: `${name} — ${PERIOD_LABELS[picker.period]}`,
      bucket: 'expense',
      rows: flows.expenseRows.filter(t => folded.has(t.category)),
      total: value,
    });
  };

  const shareOf = (value: number): string =>
    flows.expenses.greaterThan(0)
      ? `${formatDecimal(toDecimal(value).dividedBy(flows.expenses).times(100), 1)}%`
      : '—';

  /** One row: a group's heading, or a category inside it. */
  const renderLine = (
    line: SpendingLine,
    look: { heading: boolean; categoryIds: readonly string[]; focused: boolean }
  ): React.JSX.Element => {
    const ink = look.heading ? 'font-semibold text-gray-900 dark:text-white' : 'text-gray-700 dark:text-gray-300';
    const quiet = look.heading ? 'font-semibold text-gray-700 dark:text-gray-200' : 'text-gray-500 dark:text-gray-400';
    const share = line.share === null ? '—' : `${formatDecimal(line.share, 1)}%`;
    return (
      <tr
        key={`${look.heading ? 'group' : 'line'}-${line.categoryId}`}
        ref={look.focused ? categoryFocus.focusRef : undefined}
        aria-current={look.focused ? 'true' : undefined}
        className={`border-t border-gray-100 dark:border-gray-700 ${
          look.heading ? 'bg-gray-50 dark:bg-gray-700' : ''
        } ${look.focused ? ARRIVAL_ROW_CLASS : ''}`}
      >
        <th scope="row" className={`py-2 pr-3 text-left font-normal ${NAME_WRAPS} ${look.heading ? 'pl-4 md:pl-6' : 'pl-8 md:pl-12'}`}>
          <button
            type="button"
            onClick={() => drillInto(look.categoryIds, line.name, line.total)}
            className={`text-left text-sm ${ink} hover:underline rounded`}
            title={`${line.name} — view these transactions`}
          >
            <span><BreakableName name={line.name} /></span>
          </button>
          <NarrowLine until="md">
            {formatCount(line.count)} {line.count === 1 ? 'transaction' : 'transactions'}
          </NarrowLine>
        </th>
        <td className={`${COLUMN_FROM.md} px-3 py-2 text-sm text-right tabular-nums ${quiet}`}>
          {formatCount(line.count)}
        </td>
        <td className={`${COLUMN_FROM.md} px-3 py-2 text-sm text-right tabular-nums ${quiet}`}>{share}</td>
        <td className={`px-4 md:px-6 py-2 text-sm text-right tabular-nums whitespace-nowrap ${ink}`}>
          {formatCurrency(line.total)}
          <NarrowLine until="md">{share}</NarrowLine>
        </td>
      </tr>
    );
  };

  const renderGroup = (group: SpendingGroup): React.JSX.Element => {
    // A group that only holds its own payments needs no second row saying so.
    const holdsOnlyItself = group.lines.length === 1 && group.lines[0].categoryId === group.categoryId;
    const open = showDetail && !holdsOnlyItself;
    return (
      <React.Fragment key={group.categoryId}>
        {renderLine(group, {
          heading: true,
          categoryIds: group.lines.map(line => line.categoryId),
          // With its categories folded away, the heading is where one of them is.
          focused: !open && group.lines.some(line => categoryFocus.isFocused(line.categoryId)),
        })}
        {open && group.lines.map(line => renderLine(line, {
          heading: false,
          categoryIds: [line.categoryId],
          focused: categoryFocus.isFocused(line.categoryId),
        }))}
      </React.Fragment>
    );
  };

  /**
   * When the fold outweighs the largest named slice, the ring is the wrong
   * instrument (Design ruling, 24 Aug §2): the spend simply isn't
   * concentrated, so a top-4-plus-remainder ring is one enormous quiet wedge
   * and four slivers — and quietest-step placement assumes the fold is the
   * TAIL. Say the shape of the data instead and let the table do the work
   * it already does well. Same rule as "one point is not a time series",
   * one dimension over.
   */
  const fold = pieData.find(d => !d.categoryId);
  const largestNamed = pieData.find(d => d.categoryId);
  // >= — ties count as dominance (Design, 24 Aug §4): a fold as big as the
  // biggest category is already not a tail.
  const spreadNote = fold && largestNamed && fold.value >= largestNamed.value
    ? { count: totals.length, name: largestNamed.name, share: shareOf(largestNamed.value) }
    : null;

  return (
    <div className="max-w-[var(--report-max,1400px)] mx-auto space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <ReportAccountMultiSelect accounts={everyAccount} selection={selection} />
        <ReportExportBar
          title="Spending by category"
          dateRange={PERIOD_LABELS[picker.period]}
          rows={rows}
          flows={flows}
          categories={categories}
          accounts={everyAccount}
          convert={convert}
          charts={[chartRef]}
        />
      </div>

      <UncategorisedReviewBand flows={flows} categories={categories} />

      <div className="bg-white dark:bg-gray-800 rounded-lg border border-line dark:border-gray-700 p-6">
        <div className="flex flex-wrap items-baseline justify-between gap-2 mb-1">
          <h2 className="text-card font-semibold text-theme-heading dark:text-white">
            Where the money went
          </h2>
          <span className="text-card font-bold tabular-nums text-red-600 dark:text-red-400">
            {flows.holdsForeign ? '\u2248 ' : ''}{formatCurrency(flows.expenses)}
          </span>
        </div>
        <p className="text-sm text-gray-500 dark:text-gray-400 mb-4">
          {PERIOD_LABELS[picker.period]}{spreadNote ? '' : ' — click a slice for the transactions behind it.'}
        </p>
        {pieData.length === 0 ? (
          <p className="text-center py-16 text-gray-400">No categorised spending in this period</p>
        ) : spreadNote ? (
          <p className="text-body text-gray-600 dark:text-gray-300" data-testid="spending-spread-note">
            Spending is spread across {formatCount(spreadNote.count)} categories — the
            largest, {spreadNote.name}, is {spreadNote.share} of the total. Every category
            is listed in the table below.
          </p>
        ) : (
          <div className="h-80" ref={chartRef}>
            <ResponsiveContainer width="100%" height="100%">
              <RechartsPieChart>
                <Pie
                  data={pieData}
                  dataKey="value"
                  nameKey="name"
                  innerRadius="55%"
                  outerRadius="85%"
                  strokeWidth={0}
                  isAnimationActive={false}
                  cursor="pointer"
                  onClick={(entry) => {
                    const datum = ((entry as { payload?: typeof pieData[number] })?.payload ?? entry) as typeof pieData[number];
                    if (!datum) return;
                    if (datum.categoryId) drillInto([datum.categoryId], datum.name, datum.value);
                    else drillIntoRemainder(datum.name, datum.value);
                  }}
                >
                  {pieData.map((entry, index) => (
                    // The remainder has no categoryId; its label is unique.
                    <Cell key={entry.categoryId ?? entry.name} fill={categoricalColor(ramp, index)} />
                  ))}
                </Pie>
                <Tooltip
                  contentStyle={chartTooltipStyle} itemStyle={chartTooltipItemStyle} separator=": "
                  formatter={(value: number | string) =>
                    formatCurrency(typeof value === 'number' ? value : Number(value))
                  }
                />
                {/* itemSorter: recharts' default ('value' — the LABEL, for a
                    pie) alphabetises the legend, which floated "N smaller
                    categories" above the real ones. A constant sorter keeps
                    payload order: rank order, the fold last — the same order
                    the ring is painted in. */}
                {/* iconSize 16: the ramp's neighbours need a swatch big
                    enough to tell apart — at recharts' default the named
                    slates read as two tones (Design §11, landed 24 Aug). */}
                <Legend layout="vertical" align="right" verticalAlign="middle" formatter={legendText} itemSorter={() => 0} iconSize={16} />
              </RechartsPieChart>
            </ResponsiveContainer>
          </div>
        )}
      </div>

      <div className="bg-white dark:bg-gray-800 rounded-lg border border-line dark:border-gray-700">
        <div className="p-6 pb-3 flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-card font-semibold text-theme-heading dark:text-white">Every category</h2>
            <p className="text-sm text-gray-500 dark:text-gray-400 mt-1">
              Under your own groups. Press a heading to change the order, or a name to see its transactions.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setShowDetail(!showDetail)}
            aria-pressed={showDetail}
            title={showDetail ? 'Show group totals only' : 'Show every category under each group'}
            className={`px-3 py-1 text-sm font-medium rounded-lg border transition-colors ${
              showDetail
                ? 'border-[#1a2332] dark:border-[#2d3a4d] bg-[#1a2332] dark:bg-[#2d3a4d] text-white'
                : 'border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-gray-200'
            }`}
          >
            Subcategories
          </button>
        </div>
        {listed.length === 0 ? (
          <p className="text-center py-16 text-gray-400">No categorised spending in this period</p>
        ) : (
          <>
            <ReportOrderBy columns={Object.values(COLUMNS)} sort={sort} onSort={setSort} until="md" />
            {/* The table scrolls inside its own box; the page never scrolls sideways. */}
            <div className="overflow-x-auto rounded-b-2xl">
              <table className="min-w-full text-sm">
                <caption className="sr-only">Spending by category for the selected period</caption>
                <thead className="bg-gray-100 dark:bg-gray-900">
                  <tr>
                    <SortHeading column={COLUMNS.name} sort={sort} onSort={setSort} align="left" className="px-4 md:px-6" />
                    <SortHeading column={COLUMNS.count} sort={sort} onSort={setSort} from="md" className="px-3" />
                    <SortHeading column={COLUMNS.share} sort={sort} onSort={setSort} from="md" className="px-3" />
                    <SortHeading column={COLUMNS.total} sort={sort} onSort={setSort} className="px-4 md:px-6" />
                  </tr>
                </thead>
                <tbody>{listed.map(renderGroup)}</tbody>
                <tfoot className="border-t-2 border-gray-200 dark:border-gray-600 bg-gray-100 dark:bg-gray-900">
                  <tr>
                    <th scope="row" className="px-4 md:px-6 py-3 text-left text-sm font-semibold text-gray-900 dark:text-white">
                      Total
                    </th>
                    <td className={COLUMN_FROM.md} />
                    <td className={COLUMN_FROM.md} />
                    <td className="px-4 md:px-6 py-3 text-sm text-right font-bold tabular-nums whitespace-nowrap text-gray-900 dark:text-white">
                      {formatCurrency(flows.expenses)}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </>
        )}
      </div>

      <ReportDrillModal target={drill} onClose={() => setDrill(null)} categories={categories} />
    </div>
  );
}
