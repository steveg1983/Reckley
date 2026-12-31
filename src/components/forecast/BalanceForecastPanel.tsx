import React, { useMemo, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import {
  ResponsiveContainer,
  ComposedChart,
  Area,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ReferenceLine,
  ReferenceDot,
} from 'recharts';
import { useApp } from '../../contexts/AppContextSupabase';
import { useCurrencyDecimal } from '../../hooks/useCurrencyDecimal';
import { useExpectedItems } from '../../hooks/useExpectedItems';
import { usePendingAtBank } from '../../hooks/usePendingAtBank';
import { useNegativeTone } from '../../contexts/NegativesInRedContext';
import AccountSelector from '../common/AccountSelector';
import ExpectedItemControls from './ExpectedItemControls';
import { sayNote } from '../../utils/expectedSay';
import { lineMarkers, seriesWash, seriesWashFill } from '../charts/richLine';
import { decompositionSeries, useIsDarkGround, useChartTooltipStyle, useChartTooltipItemStyle } from '../charts/chartColors';
import { compactValueTick, netWorthValueAxis } from '../../utils/netWorthSeries';
import { addDays, addMonths, type ExpectedItem } from '../../utils/expectedItems';
import { FORECAST_TAB_DAYS, forecastBalance, lowestPointLabelSide, type ForecastLine } from '../../utils/balanceForecast';
import { forecastInterestLine } from '../../utils/forecastInterestLine';
import { INTEREST_LINE_NAME, interestLineCaption } from '../../utils/loanPayoffWords';
import { isCardAccountTypeValue } from '../../utils/accountNumberInput';
import { formatDate } from '../../utils/dateFormatter';
import { aboutAmount } from '../../utils/aboutAmount';
import { todayIsoDay } from '../../utils/futureDate';
import { preserveDemoParam } from '../../utils/navigation';
import type { Account } from '../../types';
import { compareText } from '../../utils/localeFormat';

/**
 * THE FORECAST TAB: one account's balance, forward, day by day (owner, 1-2 Dec
 * 2026).
 *
 * Built from the recurring payments the user has CONFIRMED and the items they
 * made by hand with a date after today (utils/expectedItems, with the owner's
 * says about single occurrences laid on), the real rows already entered for
 * future dates, and what the bank says is pending. Every figure here is a forecast and says so; the real
 * balance on every other screen is never touched by it.
 *
 * The page answers two questions, in this order: will this account go past
 * the line I asked to be warned at, and when is it at its worst? The
 * consequence comes first and is the only thing given colour, because it is
 * the only thing that needs attention. Then every item the line is made from,
 * in date order, starting from the figures it starts from, so each step in the
 * line can be traced to something with a name.
 *
 * Without a confirmed pattern there is nothing to forecast, and an empty chart
 * would look like a flat balance; the tab says so and points to where patterns
 * are confirmed instead.
 *
 * On a loan whose interest is added as it goes and whose rate the person gave,
 * a second, dotted line is the same forecast with the estimated interest added
 * on each monthly anniversary (utils/forecastInterestLine, the payoff note's
 * own interest step), named "about" and captioned as an estimate. It is drawn
 * beside the main line and never changes it: the Dashboard's warning and the
 * phone's push read the main line, and so do the crossing, the lowest point
 * and every step listed below.
 */

type Horizon = '90-days' | '12-months';

const CHART_KEY = 'balance-forecast';
const LATE_WORDS = 'Expected, not yet seen';

const isCurrentAccount = (account: Account): boolean => account.type === 'current' || account.type === 'checking';

const dayDate = (day: string): string => formatDate(`${day}T00:00:00`, { day: 'numeric', month: 'short', year: 'numeric' });
const dayTick = (day: string): string => formatDate(`${day}T00:00:00`, { day: 'numeric', month: 'short' });

interface BalanceForecastPanelProps {
  /** The account to open on, from the Dashboard's forecast warning; ignored unless it is open. */
  initialAccountId?: string | null;
}

export default function BalanceForecastPanel({ initialAccountId = null }: BalanceForecastPanelProps): React.JSX.Element {
  const { accounts, transactions, suggestionDismissalsStatus, expectedPlansStatus } = useApp();
  const { formatCurrency } = useCurrencyDecimal();
  const negativeTone = useNegativeTone();
  const location = useLocation();
  const isDark = useIsDarkGround();
  const tooltipStyle = useChartTooltipStyle();
  const tooltipItemStyle = useChartTooltipItemStyle();
  const series = decompositionSeries(isDark);

  // The first open current account, else the first open account; the user's
  // own pick wins once made, and survives only while that account is open.
  // A link from the Dashboard's warning arrives as that pick.
  const defaultAccountId = (accounts.find(isCurrentAccount) ?? accounts[0])?.id ?? '';
  const [chosenAccountId, setChosenAccountId] = useState(initialAccountId ?? '');
  const accountId = accounts.some(a => a.id === chosenAccountId) ? chosenAccountId : defaultAccountId;
  const account = accounts.find(a => a.id === accountId);

  const [horizon, setHorizon] = useState<Horizon>('90-days');
  const today = todayIsoDay();
  const until = horizon === '90-days'
    ? addDays(today, FORECAST_TAB_DAYS)
    : addMonths(today, 12, Number(today.slice(8, 10)));

  const items = useExpectedItems(accountId, today, until);
  const pending = usePendingAtBank(accountId);
  // Until both lists are read, an empty answer is not "you confirmed none".
  const failed = suggestionDismissalsStatus === 'error' || expectedPlansStatus === 'error';
  const plansRead = suggestionDismissalsStatus === 'ready' && expectedPlansStatus === 'ready';

  const forecast = useMemo(() => {
    if (!account) return null;
    return forecastBalance({
      account,
      transactions,
      expected: items.expected,
      pendingTotal: pending ? pending.total : null,
      today,
      until,
      compareLabels: compareText,
    });
  }, [account, transactions, items.expected, pending, today, until]);

  const interestLine = useMemo(
    () => (account && forecast ? forecastInterestLine(account, forecast.series) : null),
    [account, forecast]
  );
  const chartData = useMemo(() => {
    if (!forecast) return [];
    return forecast.series.map((point, index) => ({
      ...point,
      withInterest: interestLine ? interestLine.points[index]?.balance : undefined,
    }));
  }, [forecast, interestLine]);

  if (!account || !forecast) {
    return (
      <div className="bg-white dark:bg-gray-800 rounded-lg border border-line dark:border-gray-700 p-6">
        <p className="text-body text-gray-500 dark:text-gray-400">There is no open account to forecast.</p>
      </div>
    );
  }

  const currency = account.currency;
  const money = (amount: number, about = false): string =>
    about ? aboutAmount(formatCurrency(amount, currency)) : formatCurrency(amount, currency);
  const isCard = isCardAccountTypeValue(account.type);

  const describeLine = (line: ForecastLine): string | null => {
    const said = line.expected ? sayNote(line.expected, amount => money(amount)) : null;
    if (line.kind === 'late') {
      return said ?? `${LATE_WORDS}, due ${dayDate(line.dueDate)}`;
    }
    if (line.kind === 'entered') return 'Already entered in your register';
    return said;
  };

  /** An expected occurrence that is not on the line, with its controls. */
  const apartRow = (item: ExpectedItem): React.JSX.Element => (
    <li key={`${item.key}-${item.date}`} className="py-1.5">
      <div className="flex items-baseline gap-3">
        <span className="w-24 sm:w-28 shrink-0 tabular-nums">{dayDate(item.date)}</span>
        <span className="flex-1 min-w-0 truncate">{item.label}</span>
        <span className="w-24 sm:w-28 shrink-0 text-right tabular-nums">{money(item.amount, item.about)}</span>
      </div>
      <div className="not-italic"><ExpectedItemControls item={item} /></div>
    </li>
  );

  /**
   * One step of the line. On a phone the date sits above the name, so the two
   * figures keep their columns at 375px.
   */
  const stepRow = (
    key: string,
    day: string,
    title: string,
    note: string | null,
    amount: string | null,
    balance: number,
    expected: ExpectedItem | null = null
  ): React.JSX.Element => (
    <li key={key} className="py-1.5 border-t border-gray-50 dark:border-gray-700/50 first:border-0">
      <div className="flex items-baseline gap-3">
      <span className="flex-1 min-w-0 sm:flex sm:items-baseline sm:gap-3">
        <span className="block sm:w-28 sm:shrink-0 text-xs sm:text-sm tabular-nums text-gray-500 dark:text-gray-400">{dayDate(day)}</span>
        <span className="block min-w-0">
          <span className="block truncate text-gray-900 dark:text-white">{title}</span>
          {note !== null && <span className="block text-xs text-gray-500 dark:text-gray-400">{note}</span>}
        </span>
      </span>
      <span className="w-24 sm:w-28 shrink-0 text-right tabular-nums text-gray-700 dark:text-gray-300">{amount}</span>
      <span className={`w-24 sm:w-28 shrink-0 text-right tabular-nums ${negativeTone(balance, 'text-gray-900 dark:text-white')}`}>
        {money(balance)}
      </span>
      </div>
      {expected && <ExpectedItemControls item={expected} />}
    </li>
  );

  const lowestLabelPosition = lowestPointLabelSide(forecast);

  const axis = netWorthValueAxis([
    ...forecast.series.map(point => point.balance),
    ...(interestLine ? interestLine.points.map(point => point.balance) : []),
    ...(forecast.warningLevel === null ? [] : [forecast.warningLevel]),
  ]);

  return (
    <div className="space-y-4">
      <div className="bg-white dark:bg-gray-800 rounded-lg border border-line dark:border-gray-700 p-4 sm:p-6">
        <div className="flex flex-wrap items-end gap-3">
          <div className="w-full sm:w-72">
            <span className="block text-xs text-gray-500 dark:text-gray-400 mb-1">Account</span>
            <AccountSelector
              accounts={accounts}
              selectedAccountId={accountId}
              onAccountChange={setChosenAccountId}
              placeholder="Choose an account"
              searchPlaceholder="Search accounts…"
              ariaLabel="Account to forecast"
            />
          </div>
          <div className="flex items-center rounded-lg bg-gray-100 dark:bg-gray-700 p-0.5" role="group" aria-label="How far ahead to forecast">
            {([['90-days', '90 days'], ['12-months', '12 months']] as const).map(([value, name]) => (
              <button
                key={value}
                type="button"
                onClick={() => setHorizon(value)}
                aria-pressed={horizon === value}
                className={`px-3 py-1 text-sm font-medium rounded-md transition-colors ${
                  horizon === value
                    ? 'bg-white dark:bg-gray-800 text-gray-900 dark:text-white shadow-sm'
                    : 'text-gray-600 dark:text-gray-300 hover:text-gray-900 dark:hover:text-gray-100'
                }`}
              >
                {name}
              </button>
            ))}
          </div>
        </div>
      </div>

      {items.patternCount === 0 && items.handMadeCount === 0 && !plansRead ? (
        <p role="status" className="text-body text-gray-500 dark:text-gray-400">
          {failed ? 'This forecast could not be loaded.' : 'Loading…'}
        </p>
      ) : items.patternCount === 0 && items.handMadeCount === 0 ? (
        <div className="bg-white dark:bg-gray-800 rounded-lg border border-line dark:border-gray-700 p-6" data-testid="forecast-no-patterns">
          <h2 className="text-card font-semibold text-theme-heading dark:text-white">Nothing to forecast yet</h2>
          <p className="text-body text-gray-500 dark:text-gray-400 mt-1">
            {account.name} has no recurring payments you have confirmed and nothing expected that you added, and the
            forecast is built from those. Confirm the ones you recognise on{' '}
            <Link to={preserveDemoParam('/recurring-payments', location.search)} className="text-primary hover:underline">
              Recurring Payments
            </Link>
            , or add a transaction dated after today to save it as expected, and this account’s forecast appears here.
          </p>
        </div>
      ) : (
        <>
          <div className="bg-white dark:bg-gray-800 rounded-lg border border-line dark:border-gray-700 p-4 sm:p-6">
            <h2 className="text-card font-semibold text-theme-heading dark:text-white">Forecast balance</h2>
            <p className="text-dense text-gray-500 dark:text-gray-400 mt-1">
              A forecast, not your balance: built from the recurring payments you have confirmed and what you added as
              expected, from today to {dayDate(until)}. Nothing here is in your ledger.
            </p>

            {forecast.firstPastWarning !== null && (
              <p role="status" className="mt-3 text-body font-semibold text-amber-700 dark:text-amber-300" data-testid="forecast-crossing">
                Forecast to go {isCard ? 'past' : 'below'} your warning level on {dayDate(forecast.firstPastWarning)}.{' '}
                <span className="font-normal text-gray-700 dark:text-gray-300">
                  {isCard
                    ? 'A payment to the card before then would keep it inside the line.'
                    : 'Money in before then would keep it above the line.'}
                </span>
              </p>
            )}
            <p className="mt-2 text-body text-gray-900 dark:text-white" data-testid="forecast-lowest">
              Lowest forecast: <span className={`tabular-nums font-semibold ${negativeTone(forecast.lowest.balance, '')}`}>{money(forecast.lowest.balance)}</span>
              {' '}on {dayDate(forecast.lowest.date)}
            </p>

            <div className="h-80 mt-4" role="img" aria-label={`Forecast balance of ${account.name}, day by day to ${dayDate(until)}`}>
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart data={chartData}>
                  {seriesWash(CHART_KEY, series.total.color, isDark)}
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(107, 114, 128, 0.2)" />
                  {/* preserveStart: the first tick is always today's, and says
                      so. recharts' default keeps the END tick and drops the
                      first, so the line began under a "3 Dec" on the 2nd. */}
                  <XAxis
                    dataKey="date"
                    tick={{ fill: '#6B7280', fontSize: 12 }}
                    minTickGap={32}
                    interval="preserveStart"
                    tickFormatter={(day: string) => (day === today ? 'Today' : dayTick(day))}
                  />
                  <YAxis tick={{ fill: '#6B7280', fontSize: 12 }} tickFormatter={compactValueTick} width={70} {...axis} />
                  <Tooltip
                    formatter={(value: number | string) => formatCurrency(typeof value === 'number' ? value : Number(value), currency)}
                    labelFormatter={(day: string) => `Forecast for ${dayDate(day)}`}
                    contentStyle={tooltipStyle} itemStyle={tooltipItemStyle} separator=": "
                  />
                  {forecast.warningLevel !== null && (
                    <ReferenceLine
                      y={forecast.warningLevel}
                      stroke={series.part.color}
                      strokeDasharray={series.part.dash}
                      label={{ value: 'Warning level', position: 'insideTopLeft', fill: '#6B7280', fontSize: 12 }}
                    />
                  )}
                  <Area
                    type="monotone"
                    dataKey="balance"
                    name="Forecast balance"
                    stroke={series.total.color}
                    strokeWidth={series.total.width}
                    fill={seriesWashFill(CHART_KEY, series.total.color, isDark)}
                    fillOpacity={1}
                    {...lineMarkers(forecast.series, series.total.color)}
                    isAnimationActive={false}
                  />
                  {interestLine && (
                    <Line
                      type="monotone"
                      dataKey="withInterest"
                      name={INTEREST_LINE_NAME}
                      stroke={series.counterpart.color}
                      strokeWidth={series.counterpart.width}
                      strokeDasharray={series.counterpart.dash}
                      dot={false}
                      activeDot={false}
                      isAnimationActive={false}
                    />
                  )}
                  <ReferenceDot
                    x={forecast.lowest.date}
                    y={forecast.lowest.balance}
                    r={4}
                    fill={series.total.color}
                    stroke="none"
                    label={{ value: 'Lowest', position: lowestLabelPosition, fill: '#6B7280', fontSize: 12 }}
                  />
                </ComposedChart>
              </ResponsiveContainer>
            </div>
            {interestLine && (
              <p className="mt-2 text-dense text-gray-500 dark:text-gray-400" data-testid="forecast-interest-line">
                <span className="font-semibold text-gray-600 dark:text-gray-300">{INTEREST_LINE_NAME}:</span>{' '}
                about {money(interestLine.interest)} of interest by {dayDate(until)}.{' '}
                {interestLineCaption(interestLine.rate)}
              </p>
            )}
          </div>

          <div className="bg-white dark:bg-gray-800 rounded-lg border border-line dark:border-gray-700 p-4 sm:p-6">
            <h2 className="text-card font-semibold text-theme-heading dark:text-white">What the forecast is made of</h2>
            <p className="text-dense text-gray-500 dark:text-gray-400 mt-1">
              Every step in the line, in date order, with the forecast balance after it.
            </p>
            <ul className="mt-3 text-sm" data-testid="forecast-lines">
              {stepRow('today', today, 'Balance today', null, null, forecast.balanceToday)}
              {forecast.pendingTotal !== null
                && stepRow('pending', today, 'Pending at the bank', null, money(forecast.pendingTotal), forecast.startingBalance)}
              {forecast.lines.map((line, index) =>
                // Forecast lines carry no id of their own; position in one
                // reading is the only identity they have.
                stepRow(`${line.date}-${index}`, line.date, line.label, describeLine(line), money(line.amount, line.about), line.balance, line.expected)
              )}
            </ul>

            {items.dropped.length > 0 && (
              <div className="mt-4 pt-3 border-t-2 border-dashed border-gray-300 dark:border-gray-600">
                <p className="text-xs text-gray-500 dark:text-gray-400">
                  Not seen: dropped from the forecast. Each was due more than a week ago and has not arrived, so it is
                  not counted. Later payments of the same kind still are.
                </p>
                <ul className="mt-1 text-sm text-gray-400 dark:text-gray-500 italic">
                  {items.dropped.map(apartRow)}
                </ul>
              </div>
            )}

            {items.skipped.length > 0 && (
              <div className="mt-4 pt-3 border-t-2 border-dashed border-gray-300 dark:border-gray-600" data-testid="forecast-skipped">
                <p className="text-xs text-gray-500 dark:text-gray-400">
                  Skipped: you said these are not coming this time, so they are not counted.
                </p>
                <ul className="mt-1 text-sm text-gray-400 dark:text-gray-500 italic">
                  {items.skipped.map(apartRow)}
                </ul>
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}
