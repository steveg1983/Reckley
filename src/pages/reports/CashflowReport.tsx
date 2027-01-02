import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useApp } from '../../contexts/AppContextSupabase';
import { ChevronDownIcon } from '../../components/icons';
import { NarrowLine } from '../../components/reports/NarrowLine';
import { COLUMN_FROM, NAME_WRAPS } from '../../components/reports/narrowColumns';
import ReportAccountMultiSelect from '../../components/reports/ReportAccountMultiSelect';
import ReportDrillModal, { type ReportDrillTarget } from '../../components/reports/ReportDrillModal';
import { useCashAccountSelection } from '../../hooks/useCashAccountSelection';
import { useCashflowChoice } from '../../hooks/useCashflowChoice';
import { useCurrencyDecimal } from '../../hooks/useCurrencyDecimal';
import { datedFactors } from '../../hooks/useFlowConvert';
import { useHistoricalAccounts } from '../../hooks/useHistoricalAccounts';
import { useNetWorthConversion } from '../../hooks/useNetWorthConversion';
import { buildCashflow, countCashflow, type CashflowGroup, type CashflowLine, type CashKind, type CashSide } from '../../utils/cashflow';
import { formatDate } from '../../utils/dateFormatter';
import { dayOf, ledgerDate } from '../../utils/dayKey';
import { toDecimal } from '../../utils/decimal';
import { formatCurrency as formatIn } from '../../utils/currency-decimal';
import { todayIsoDay } from '../../utils/futureDate';
import type { ReportViewProps } from './types';

/**
 * Cashflow (owner, 1 Jan 2027: "did my real cash go up or down, and why?").
 * The rule, and why it is not income and expenditure, is in utils/cashflow.
 *
 * Every figure that can be left out has a tick box beside it (owner, the same
 * day: "allow users to play about with what is included"). What is left out
 * stays on the page, struck through, and is said in the sum at the top: the
 * cash in the accounts does not change because a line was unticked.
 *
 * On a phone it is four lines, then the months, then what it was. The months
 * across the top are drawn only where there is room for them.
 */

/** More months than this across the top would be a grid to swipe, not to read. */
const MONTHS_ACROSS = 12;

const CARD = 'bg-white dark:bg-gray-800 rounded-lg border border-line dark:border-gray-700';
const GOOD = 'text-green-700 dark:text-green-400';
const BAD = 'text-red-600 dark:text-red-400';
const PLAIN = 'text-gray-900 dark:text-white';
const HEAD = 'px-3 py-2 text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400';
const FIGURE = 'px-3 py-2 text-sm text-right tabular-nums whitespace-nowrap';

const KINDS: Record<CashSide, readonly { kind: CashKind; label: string }[]> = {
  in: [
    { kind: 'money', label: 'Income and other money in' },
    { kind: 'cards', label: 'From credit cards' },
    { kind: 'transfers', label: 'Transfers from your other accounts' },
  ],
  out: [
    { kind: 'money', label: 'Spending and other money out' },
    { kind: 'cards', label: 'Credit card payments' },
    { kind: 'transfers', label: 'Transfers to your other accounts' },
  ],
};

/** Ticked, unticked, or part of it: a box over several lines can be none of the first two. */
function CountBox({ label, lines, counts, onChange }: {
  label: string;
  lines: readonly CashflowLine[];
  counts: (line: CashflowLine) => boolean;
  onChange: (counted: boolean) => void;
}): React.JSX.Element {
  const box = useRef<HTMLInputElement>(null);
  const all = lines.every(counts);
  const some = !all && lines.some(counts);
  useEffect(() => { if (box.current) box.current.indeterminate = some; }, [some]);
  return <input ref={box} type="checkbox" className="shrink-0" aria-label={`Count ${label}`} checked={all} onChange={() => onChange(!all)} />;
}

const monthName = (key: string): string => formatDate(ledgerDate(`${key}-15`), { month: 'short', year: '2-digit' });

export default function CashflowReport({ picker }: ReportViewProps): React.JSX.Element {
  const { accounts: openAccounts, transactions, transactionSplits, categories } = useApp();
  const accounts = useHistoricalAccounts(openAccounts);
  const selection = useCashAccountSelection(accounts);
  const { formatCurrency } = useCurrencyDecimal();
  const { conversionAt, historical, displayCurrency } = useNetWorthConversion(accounts, { range: { from: null, to: null } });
  const [drill, setDrill] = useState<ReportDrillTarget | null>(null);
  // Groups the person has opened or shut; the transfers start open.
  const [flipped, setFlipped] = useState<ReadonlySet<string>>(new Set());
  const { range } = picker;
  const { selectedIds } = selection;

  const flow = useMemo(() => {
    const dated = historical && conversionAt !== null ? datedFactors(conversionAt) : null;
    return buildCashflow({
      accounts, cashIds: selectedIds, transactions, splits: transactionSplits, categories, range,
      today: todayIsoDay(), displayCurrency,
      rateOn: (account, day) => dated?.({ accountId: account.id, date: ledgerDate(day) }) ?? null,
    });
  }, [accounts, selectedIds, transactions, transactionSplits, categories, range, conversionAt, historical, displayCurrency]);

  const choice = useCashflowChoice();
  const { counts } = choice;
  const counted = countCashflow(flow, counts);
  const isPartial = flow.groups.some(group => !group.lines.every(counts));
  /** The lines a figure stands for: the counted ones, or all of them, struck through, when none is. */
  const shown = (lines: readonly CashflowLine[]): { lines: readonly CashflowLine[]; isOut: boolean } => {
    const kept = lines.filter(counts);
    return kept.length === 0 ? { lines, isOut: lines.length > 0 } : { lines: kept, isOut: false };
  };
  const totalOf = (lines: readonly CashflowLine[], index: number | null): number =>
    lines.reduce((sum, line) => sum.plus(index === null ? line.total : line.byMonth[index]), toDecimal(0)).toNumber();
  const rowsIn = (lines: readonly CashflowLine[]): CashflowLine['rows'] => lines.flatMap(line => line.rows);
  const linesOn = (side: CashSide): CashflowLine[] => flow.groups.filter(group => group.side === side).flatMap(group => group.lines);

  const change = toDecimal(flow.closing).minus(flow.opening).toNumber();
  const signed = (value: number): string => (value > 0 ? `+${formatCurrency(value)}` : formatCurrency(value));
  // Twelve months across fit a laptop only without the pence; the total beside
  // the name, and the press of a figure, are exact.
  const whole = (value: number): string => `${value > 0 ? '+' : ''}${formatIn(value, displayCurrency, { wholePounds: true })}`;
  const tone = (value: number): string => (value > 0 ? GOOD : value < 0 ? BAD : PLAIN);
  /** What a line did to the cash: money out is less of it. */
  const effect = (side: CashSide, value: number): number => (side === 'in' || value === 0 ? value : -value);

  const open = (line: Pick<CashflowLine, 'label' | 'side'>, rows: CashflowLine['rows'], value: number, month: string | null): void => {
    const inMonth = month === null ? rows : rows.filter(row => dayOf(row.date).startsWith(month));
    setDrill({
      title: `${line.label} — ${month === null ? 'whole period' : monthName(month)}`,
      bucket: 'neutral',
      rows: [...inMonth].sort((a, b) => (dayOf(a.date) < dayOf(b.date) ? 1 : -1)),
      total: effect(line.side, value),
    });
  };
  const openSide = (side: CashSide, month: string | null, value: number): void =>
    open(
      { label: side === 'in' ? 'Cash in' : 'Cash out', side },
      rowsIn(linesOn(side).filter(counts)),
      value, month
    );

  const openMonth = (month: string, value: number): void =>
    open({ label: 'Cash in and out', side: 'in' }, rowsIn([...linesOn('in'), ...linesOn('out')].filter(counts)), value, month);

  const figureButton = (label: string, value: number, side: CashSide, onClick: () => void, print = signed, isOut = false): React.JSX.Element =>
    value === 0 ? <span className="text-gray-400 dark:text-gray-500">—</span> : (
      <button type="button" onClick={onClick} aria-label={`${label}: ${signed(effect(side, value))}${isOut ? ', left out' : ''}. Show the payments`}
        className={`rounded px-1 -mx-1 tabular-nums hover:bg-gray-50 dark:hover:bg-gray-700/50 ${isOut ? 'line-through text-gray-500 dark:text-gray-400' : `hover:underline ${tone(effect(side, value))}`}`}>
        {print(effect(side, value))}
      </button>
    );

  const monthsAcross = flow.months.length > 1 && flow.months.length <= MONTHS_ACROSS;
  const isOpen = (group: CashflowGroup): boolean => (group.kind !== 'money') !== flipped.has(group.key);
  const flip = (key: string): void => setFlipped(current => {
    const next = new Set(current);
    if (!next.delete(key)) next.add(key);
    return next;
  });

  const lineRow = (line: CashflowLine): React.ReactNode => (
    <tr key={line.key} className="border-t border-gray-50 dark:border-gray-700/50">
      <th scope="row" aria-label={line.label} className={`pl-9 pr-3 py-2 text-left text-sm font-normal text-gray-700 dark:text-gray-300 ${NAME_WRAPS}`}>
        {line.kind === 'money' ? line.label : (
          <span className="flex items-center gap-2">
            <CountBox label={line.label} lines={[line]} counts={counts} onChange={on => choice.setItem(line, on)} />
            <span>{line.label}</span>
          </span>
        )}
      </th>
      <td className={FIGURE}>{figureButton(line.label, line.total, line.side, () => open(line, line.rows, line.total, null), signed, !counts(line))}</td>
      {monthsAcross && flow.months.map((month, index) => (
        <td key={month.key} className={`${COLUMN_FROM.lg} ${FIGURE} text-xs`}>
          {figureButton(`${line.label}, ${monthName(month.key)}`, line.byMonth[index], line.side, () => open(line, line.rows, line.byMonth[index], month.key), whole, !counts(line))}
        </td>
      ))}
    </tr>
  );

  const groupRows = (group: CashflowGroup): React.ReactNode => {
    // A group of one line with the same name has nothing to unfold.
    const only = group.lines.length === 1 && group.lines[0].label === group.label ? group.lines[0] : null;
    const { lines, isOut } = shown(group.lines);
    // A kind drawn as one group is answered whole here; anything else by its item.
    const isKind = group.kind !== 'money' && !only;
    const total = totalOf(lines, null);
    return (
      <React.Fragment key={group.key}>
        <tr className="border-t border-gray-100 dark:border-gray-700">
          <th scope="row" aria-label={group.label} className={`px-3 py-2 text-left text-sm font-medium text-gray-900 dark:text-white ${NAME_WRAPS}`}>
            <span className="flex items-center gap-2">
              <CountBox label={group.label} lines={group.lines} counts={counts}
                onChange={on => (isKind ? choice.setKind(group.side, group.kind, on, flow.groups) : choice.setItem(group.lines[0], on))} />
              {only ? <span className="pl-6 block">{group.label}</span> : (
                <button type="button" aria-expanded={isOpen(group)} onClick={() => flip(group.key)} className="flex items-center gap-2 text-left">
                  <ChevronDownIcon size={16} className={`shrink-0 text-gray-400 transition-transform ${isOpen(group) ? '' : '-rotate-90'}`} />
                  <span>{group.label}</span>
                </button>
              )}
            </span>
          </th>
          <td className={`${FIGURE} font-medium`}>
            {figureButton(group.label, total, group.side, () => open(group, rowsIn(lines), total, null), signed, isOut)}
          </td>
          {monthsAcross && flow.months.map((month, index) => (
            <td key={month.key} className={`${COLUMN_FROM.lg} ${FIGURE} text-xs`}>
              {figureButton(`${group.label}, ${monthName(month.key)}`, totalOf(lines, index), group.side, () => open(group, rowsIn(lines), totalOf(lines, index), month.key), whole, isOut)}
            </td>
          ))}
        </tr>
        {!only && isOpen(group) && group.lines.map(lineRow)}
      </React.Fragment>
    );
  };

  const sideRows = (side: CashSide): React.JSX.Element => {
    const groups = flow.groups.filter(group => group.side === side);
    const title = side === 'in' ? 'Cash in' : 'Cash out';
    return (
      <tbody className="border-t-2 border-gray-200 dark:border-gray-600">
        <tr className="bg-gray-50 dark:bg-gray-700/50">
          <th scope="row" className="px-3 py-2 text-left text-sm font-semibold text-gray-900 dark:text-white">{title}</th>
          <td className={`${FIGURE} font-semibold`}>{figureButton(title, counted[side], side, () => openSide(side, null, counted[side]))}</td>
          {monthsAcross && flow.months.map((month, index) => (
            <td key={month.key} className={`${COLUMN_FROM.lg} ${FIGURE} text-xs font-semibold`}>
              {figureButton(`${title}, ${monthName(month.key)}`, counted.months[index][side], side, () => openSide(side, month.key, counted.months[index][side]), whole)}
            </td>
          ))}
        </tr>
        {groups.length === 0
          ? <tr><td colSpan={2} className="px-3 py-3 text-sm text-gray-500 dark:text-gray-400">None in this period.</td></tr>
          : groups.map(groupRows)}
      </tbody>
    );
  };

  const summary: { label: string; value: string; tone: string; side?: CashSide }[] = [
    { label: 'Cash at the start', value: formatCurrency(flow.opening), tone: PLAIN },
    ...(flow.started === 0 ? [] : [{ label: 'Held in accounts when they were added', value: signed(flow.started), tone: tone(flow.started) }]),
    { label: 'Cash in', value: signed(counted.in), tone: tone(counted.in), side: 'in' },
    { label: 'Cash out', value: signed(effect('out', counted.out)), tone: tone(effect('out', counted.out)), side: 'out' },
    ...(counted.leftOutOfIn === 0 ? [] : [{ label: 'Cash in you have left out', value: signed(counted.leftOutOfIn), tone: PLAIN }]),
    ...(counted.leftOutOfOut === 0 ? [] : [{ label: 'Cash out you have left out', value: signed(effect('out', counted.leftOutOfOut)), tone: PLAIN }]),
    ...(flow.exchange === 0 ? [] : [{ label: 'Changes in exchange rates', value: signed(flow.exchange), tone: tone(flow.exchange) }]),
    ...(flow.unexplained === 0 ? [] : [{ label: 'Not accounted for', value: signed(flow.unexplained), tone: BAD }]),
  ];

  const kindRows = (side: CashSide): React.ReactNode => KINDS[side].map(({ kind, label }) => {
    const all = linesOn(side).filter(line => line.kind === kind);
    if (all.length === 0) return null;
    const { lines, isOut } = shown(all);
    const total = totalOf(lines, null);
    return (
      <div key={kind} className="flex items-center justify-between gap-4 sm:pl-4">
        <dt className="flex items-center gap-2 text-sm text-gray-500 dark:text-gray-400">
          <CountBox label={label} lines={all} counts={counts} onChange={on => choice.setKind(side, kind, on, flow.groups)} />
          <span>{label}</span>
        </dt>
        <dd className="text-sm tabular-nums whitespace-nowrap">
          {figureButton(label, total, side, () => open({ label, side }, rowsIn(lines), total, null), signed, isOut)}
        </dd>
      </div>
    );
  });

  return (
    <div className="max-w-[var(--report-max,1400px)] mx-auto space-y-6">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <ReportAccountMultiSelect accounts={accounts} selection={selection} />
        {!selection.isUsual && (
          <button type="button" onClick={selection.backToUsual} className="text-sm text-gray-600 dark:text-gray-300 underline">
            Back to current and savings accounts
          </button>
        )}
        {isPartial && (
          <button type="button" onClick={choice.countEverything} className="text-sm text-gray-600 dark:text-gray-300 underline">
            Count everything
          </button>
        )}
      </div>

      {flow.withoutRate.length > 0 && (
        <p role="status" className="text-sm text-gray-600 dark:text-gray-300">
          Left out, because there is no exchange rate for {flow.withoutRate.length === 1 ? 'it' : 'them'}: {flow.withoutRate.join(', ')}.
        </p>
      )}

      <section aria-label="Cash at the start and the end" className={`${CARD} p-4 sm:p-6 max-w-2xl`}>
        <dl className="space-y-2">
          {summary.map(row => (
            <React.Fragment key={row.label}>
              <div className="flex items-baseline justify-between gap-4">
                <dt className="text-sm text-gray-600 dark:text-gray-300">{row.label}</dt>
                <dd className={`text-base font-medium tabular-nums ${row.tone}`}>{row.value}</dd>
              </div>
              {row.side !== undefined && kindRows(row.side)}
            </React.Fragment>
          ))}
          <div className="flex items-baseline justify-between gap-4 border-t border-gray-200 dark:border-gray-600 pt-2">
            <dt className="text-sm font-semibold text-gray-900 dark:text-white">Cash at the end</dt>
            <dd className="text-right">
              <span className={`block text-xl font-bold tabular-nums ${flow.closing < 0 ? BAD : PLAIN}`}>{formatCurrency(flow.closing)}</span>
              <span className={`block text-sm tabular-nums ${tone(change)}`}>
                {change === 0 ? 'No change' : `${change > 0 ? 'Up' : 'Down'} ${formatCurrency(Math.abs(change))}`}
              </span>
            </dd>
          </div>
        </dl>
        {flow.unexplained !== 0 && (
          <p role="alert" className="mt-3 text-sm text-gray-700 dark:text-gray-200">
            The payments below do not come to the change in these accounts. The usual cause is a split payment whose lines do not add up to it.
          </p>
        )}
      </section>

      {flow.months.length > 1 && (
        <section className={CARD}>
          <div className="p-4 sm:p-6 pb-3">
            <h2 className="text-card font-semibold text-theme-heading dark:text-white">Month by month</h2>
            {isPartial && (
              <p className="text-sm text-gray-500 dark:text-gray-400 mt-1">Without what you have left out. Cash at the end is still what was in the accounts.</p>
            )}
          </div>
          <table className="w-full text-sm">
            <thead className="bg-gray-50 dark:bg-gray-700/50">
              <tr>
                <th scope="col" className={`${HEAD} text-left`}>Month</th>
                <th scope="col" className={`${COLUMN_FROM.md} ${HEAD} text-right`}>In</th>
                <th scope="col" className={`${COLUMN_FROM.md} ${HEAD} text-right`}>Out</th>
                <th scope="col" className={`${HEAD} text-right`}>In less out</th>
                <th scope="col" className={`${HEAD} text-right`}>Cash at the end</th>
              </tr>
            </thead>
            <tbody>
              {flow.months.map((month, index) => {
                const { in: cameIn, out: wentOut } = counted.months[index];
                const net = toDecimal(cameIn).minus(wentOut).toNumber();
                const name = monthName(month.key);
                return (
                  <tr key={month.key} className="border-t border-gray-50 dark:border-gray-700/50 align-baseline">
                    <th scope="row" className="px-3 py-2 text-left text-sm font-normal text-gray-900 dark:text-white whitespace-nowrap">{name}</th>
                    <td className={`${COLUMN_FROM.md} ${FIGURE}`}>{figureButton(`Cash in, ${name}`, cameIn, 'in', () => openSide('in', month.key, cameIn))}</td>
                    <td className={`${COLUMN_FROM.md} ${FIGURE}`}>{figureButton(`Cash out, ${name}`, wentOut, 'out', () => openSide('out', month.key, wentOut))}</td>
                    <td className={`${FIGURE} ${tone(net)}`}>
                      <button type="button" onClick={() => openMonth(month.key, net)} aria-label={`${name}: ${signed(net)}. Show the payments`}
                        className="rounded px-1 -mx-1 tabular-nums hover:bg-gray-50 dark:hover:bg-gray-700/50 hover:underline">
                        {signed(net)}
                      </button>
                      <NarrowLine until="md">{formatCurrency(cameIn)} in</NarrowLine>
                      <NarrowLine until="md">{formatCurrency(wentOut)} out</NarrowLine>
                    </td>
                    <td className={`${FIGURE} font-medium ${month.closing < 0 ? BAD : PLAIN}`}>{formatCurrency(month.closing)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </section>
      )}

      <section className={CARD}>
        <div className="p-4 sm:p-6 pb-3">
          <h2 className="text-card font-semibold text-theme-heading dark:text-white">Where it came from and where it went</h2>
          <p className="text-sm text-gray-500 dark:text-gray-400 mt-1">
            Press any figure for the payments behind it. Untick anything you don’t want counted.{monthsAcross && <span className="hidden lg:inline"> The months are rounded; the totals are exact.</span>}
          </p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <caption className="sr-only">Cash in and cash out, by category and by the account it went to or came from</caption>
            <thead>
              <tr>
                <th scope="col" className={`${HEAD} text-left`}><span className="sr-only">What it was</span></th>
                <th scope="col" className={`${HEAD} text-right`}>Total</th>
                {monthsAcross && flow.months.map(month => (
                  <th key={month.key} scope="col" className={`${COLUMN_FROM.lg} ${HEAD} text-right whitespace-nowrap`}>{monthName(month.key)}</th>
                ))}
              </tr>
            </thead>
            {sideRows('in')}
            {sideRows('out')}
          </table>
        </div>
      </section>

      <p className="text-sm text-gray-500 dark:text-gray-400">
        Cash is your current and savings accounts, closed ones included. An account that belongs to an investment or to another account is not
        counted. Money moved between two cash accounts is left out, and a card counts when you pay it, not when you use it.
      </p>

      <ReportDrillModal target={drill} onClose={() => setDrill(null)} categories={categories} />
    </div>
  );
}
