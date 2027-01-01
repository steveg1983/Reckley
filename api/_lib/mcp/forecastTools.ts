/**
 * WHAT IS COMING, for Claude: an account's forecast balance, the payments
 * expected, and the recurring payments the person has confirmed (1 Jan 2027).
 *
 * The same code as the screens: `selectExpectedItems`, `forecastBalance`,
 * `confirmedRecurringPatterns`, `patternFigures`. A figure quoted in an answer
 * is the one on the Forecast tab, the register's Expected list or Recurring
 * Payments. Nothing is worked out a second way here.
 *
 * A prediction is never a transaction, and every answer says so: none of this
 * is in any balance, and ordinary spending is not in a forecast at all.
 */

import type { McpServer } from '@modelcontextprotocol/server';
import * as z from 'zod/v4';
import { DEVICE_TIME_ZONE_KEY } from '../../../src/services/push/prefs.js';
import { forecastBalance, type ForecastLine } from '../../../src/utils/balanceForecast.js';
import { confirmedRecurringPatterns } from '../../../src/utils/confirmedPatterns.js';
import { toDecimal } from '../../../src/utils/decimal.js';
import { addDays, patternFigures, selectExpectedItems, type ExpectedItem } from '../../../src/utils/expectedItems.js';
import { isoDayIn } from '../../../src/utils/futureDate.js';
import { localDay } from '../budget-status.js';
import type { ForecastLedger } from '../forecast-ledger.js';
import { usableTimeZone } from '../widget-budgets.js';
import type { PortAccount, ReckleyPort } from './port.js';
import { byCodePoint, fitPage, money, ResponseFormat, responseFormat } from './toolText.js';

export const FORECAST_TOOL_NAMES = [
  'reckley_balance_forecast',
  'reckley_expected_payments',
  'reckley_recurring_payments',
] as const;

/** As far ahead as the Forecast tab looks. */
const MAX_DAYS = 366;

const NEVER_IN_A_BALANCE =
  'These are predictions, from recurring payments the person confirmed and items they added by hand. None is in any balance, and everyday spending is not predicted.';

const annotations = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };

type Answer = { content: { type: 'text'; text: string }[]; structuredContent?: Record<string, unknown>; isError?: boolean };

const refuse = (text: string): Answer => ({ content: [{ type: 'text', text }], isError: true });

const NOT_READ_WHOLE = 'The ledger could not be read in full, so nothing was forecast: part of it would give a wrong figure.';

const localDate = (day: string): Date => {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(y, m - 1, d);
};

interface Ready {
  today: string;
  /** Open accounts: no money can move in a closed one, so nothing is due there. */
  open: Map<string, PortAccount>;
  ledger: ForecastLedger;
}

/** Everything the three read, or the sentence that says why not. */
async function read(port: ReckleyPort, now: () => Date, accountId: string | undefined): Promise<Ready | Answer> {
  const [accounts, preferences] = await Promise.all([port.listAccounts(), port.preferenceValues?.() ?? {}]);
  const values: Record<string, string> = preferences;
  if (accountId !== undefined) {
    const account = accounts.find(entry => entry.id === accountId);
    if (!account) return refuse(`No account has id ${accountId}. Find ids with reckley_list_accounts.`);
    if (!account.isActive) return refuse(`${account.name} is closed, so nothing more is expected in it.`);
  }
  const today = isoDayIn(usableTimeZone(values[DEVICE_TIME_ZONE_KEY]), now());
  const open = new Map(accounts.filter(account => account.isActive).map(account => [account.id, account]));
  const ids = accountId === undefined ? [...open.keys()] : [accountId];
  if (ids.length === 0) return refuse('There is no open account.');
  const ledger = await port.forecastLedger(ids);
  return ledger === null ? refuse(NOT_READ_WHOLE) : { today, open, ledger };
}

const amountOf = (amount: number, about: boolean, currency: string): string =>
  `${about ? 'about ' : ''}${money(amount, currency)}`;

/** What the person has said about this one occurrence, where they said anything. */
const saidAbout = (item: ExpectedItem | null, currency: string): string | null =>
  item !== null && item.changedFrom !== null
    ? `the person changed this from ${money(item.changedFrom, currency)}`
    : null;

const LINE_STATUS: Record<ForecastLine['kind'], string> = {
  late: 'late: due earlier and not yet seen, so counted today',
  entered: 'already in the register with a later date',
  expected: 'expected',
};

const answered = (body: Record<string, unknown>, lines: string[], format: string): Answer & { text: string } => {
  const text = format === ResponseFormat.JSON ? JSON.stringify(body, null, 2) : lines.join('\n');
  return { text, content: [{ type: 'text', text }], ...(format === ResponseFormat.JSON ? { structuredContent: body } : {}) };
};

const withoutText = ({ text: _text, ...answer }: Answer & { text: string }): Answer => answer;

export function registerForecastTools(server: McpServer, port: ReckleyPort, now: () => Date): void {
  const days = (preset: number) => z.number().int().min(1).max(MAX_DAYS).default(preset).describe(`How many days ahead to look, up to ${MAX_DAYS}`);

  server.registerTool(
    'reckley_balance_forecast',
    {
      title: 'Forecast of an account\'s balance',
      description: `One account's forecast, the one the app's Forecast tab draws: today's balance, each expected payment in date order with the balance after it, the lowest point, where it ends, and the first day it goes past the warning the person set. Use it for "will I run out before payday", "how much will be in X at the end of the month".

It is built only from recurring payments the person confirmed and items they added by hand. Everyday spending is NOT in it, so say that the real balance will usually be lower. Nothing in it is in any real balance. Estimated loan interest is not included.`,
      inputSchema: z.strictObject({
        account_id: z.string().min(1).describe('An open account, from reckley_list_accounts'),
        days: days(90),
        response_format: responseFormat,
      }),
      annotations,
    },
    async ({ account_id, days: ahead, response_format }) => {
      const ready = await read(port, now, account_id);
      if ('content' in ready) return ready;
      const { today, open, ledger } = ready;
      const account = open.get(account_id)!;
      const { currency } = account;
      const until = addDays(today, ahead);
      const pendingTotal = ledger.pendingTotals.get(account_id) ?? null;
      const items = selectExpectedItems({
        transactions: ledger.transactions, confirmedKeys: ledger.confirmedKeys, today, until,
        accountId: account_id, handMade: ledger.handMade, says: ledger.says, compareLabels: byCodePoint,
      });
      const forecast = forecastBalance({
        account, transactions: ledger.transactions, expected: items.expected, pendingTotal, today, until, compareLabels: byCodePoint,
      });
      const nothing = items.patternCount === 0 && items.handMadeCount === 0;
      const end = forecast.series[forecast.series.length - 1];
      return withoutText(fitPage(forecast.lines, page => {
        const body = {
          account: account.name,
          account_id,
          today,
          until,
          balance_today: money(forecast.balanceToday, currency),
          pending_at_the_bank: pendingTotal === null ? null : money(pendingTotal, currency),
          lowest: { date: forecast.lowest.date, balance: money(forecast.lowest.balance, currency) },
          at_the_end: { date: end.date, balance: money(end.balance, currency) },
          warning_level: forecast.warningLevel === null ? null : money(forecast.warningLevel, currency),
          first_day_past_warning: forecast.firstPastWarning,
          payments: page.map(line => ({
            date: line.date,
            due: line.dueDate,
            label: line.label,
            amount: amountOf(line.amount, line.about, currency),
            balance_after: money(line.balance, currency),
            status: LINE_STATUS[line.kind],
            note: saidAbout(line.expected, currency),
          })),
          payments_left_out_of_this_list: forecast.lines.length - page.length,
          basis: nothing
            ? 'Nothing is expected in this account: no recurring payment is confirmed for it and nothing was added by hand. So this is only today\'s balance, not a forecast.'
            : NEVER_IN_A_BALANCE,
        };
        const lines = [
          `# ${body.account}: forecast ${today} to ${until}`,
          `Today ${body.balance_today}${body.pending_at_the_bank ? `, with ${body.pending_at_the_bank} pending at the bank` : ''}`,
          `Lowest ${body.lowest.balance} on ${body.lowest.date} · ends at ${body.at_the_end.balance} on ${body.at_the_end.date}`,
          ...(body.warning_level === null ? [] : [
            `Warning level ${body.warning_level}: ${body.first_day_past_warning === null ? 'not passed in this time' : `first passed on ${body.first_day_past_warning}`}`,
          ]),
          '',
          ...body.payments.map(line =>
            `- ${line.date} · ${line.label} · ${line.amount} · balance ${line.balance_after}` +
            `${line.status === LINE_STATUS.expected ? '' : ` · ${line.status} (due ${line.due})`}${line.note ? ` · ${line.note}` : ''}`),
          ...(body.payments_left_out_of_this_list > 0 ? [`…and ${body.payments_left_out_of_this_list} later ones; ask for fewer days to see them all.`] : []),
          '',
          body.basis,
        ];
        return answered(body, lines, response_format);
      }));
    }
  );

  server.registerTool(
    'reckley_expected_payments',
    {
      title: 'Payments expected',
      description: `What is expected in and out over the coming days, in date order, across every open account or one of them: the app's Expected list. Use it for "what bills are due this week", "what is still to come out this month". Includes what is late and not yet seen. For the effect on a balance use reckley_balance_forecast.

A transfer between the person's own accounts is listed once for each account it touches, and is not in "in" and "out". The totals say what leaves with those transfers counted, and by_account gives each account's own: quote these, never add the list up. "about" marks a payment whose amount varies. None of these is in any balance yet.`,
      inputSchema: z.strictObject({
        account_id: z.string().min(1).optional().describe('Only this open account'),
        days: days(30),
        response_format: responseFormat,
      }),
      annotations,
    },
    async ({ account_id, days: ahead, response_format }) => {
      const ready = await read(port, now, account_id);
      if ('content' in ready) return ready;
      const { today, open, ledger } = ready;
      const until = addDays(today, ahead);
      const found = selectExpectedItems({
        transactions: ledger.transactions, confirmedKeys: ledger.confirmedKeys, today, until,
        ...(account_id === undefined ? {} : { accountId: account_id }),
        handMade: ledger.handMade, says: ledger.says, compareLabels: byCodePoint,
      });
      const here = (items: readonly ExpectedItem[]): ExpectedItem[] => items.filter(item => open.has(item.accountId));
      const expected = here(found.expected);
      const currencyOf = (item: ExpectedItem): string => open.get(item.accountId)!.currency;
      // Every total a question is likely to want is added up here, exactly: a
      // model left to add the transfers on for itself got two of them wrong
      // (1 Jan 2027). Only the leg that LEAVES an account counts as leaving.
      const nothing = () => ({ in: toDecimal(0), out: toDecimal(0), transfersIn: toDecimal(0), transfersOut: toDecimal(0) });
      type Sums = ReturnType<typeof nothing>;
      const totals = new Map<string, Sums>();
      const byAccount = new Map<string, Sums>();
      for (const item of expected) {
        const amount = toDecimal(item.amount);
        const side = item.kind === 'transfer'
          ? (amount.isNegative() ? 'transfersOut' : 'transfersIn')
          : (amount.isNegative() ? 'out' : 'in');
        for (const [sums, key] of [[totals, currencyOf(item)], [byAccount, item.accountId]] as const) {
          const total = sums.get(key) ?? nothing();
          total[side] = total[side].plus(amount.abs());
          sums.set(key, total);
        }
      }
      const described = (item: ExpectedItem) => ({
        date: item.date,
        account: open.get(item.accountId)!.name,
        label: item.label,
        amount: amountOf(item.amount, item.about, currencyOf(item)),
        status: item.state === 'late' ? 'late, not yet seen' : item.state === 'due' ? 'due today' : item.state,
        kind: item.kind,
        repeats: item.cadenceLabel,
        note: saidAbout(item, currencyOf(item)),
      });
      const skipped = here(found.skipped).map(described);
      const neverCame = here(found.dropped).map(described);
      return withoutText(fitPage(expected, page => {
        const body = {
          today,
          until,
          totals: [...totals].map(([currency, total]) => ({
            currency, in: money(total.in.toNumber(), currency), out: money(total.out.toNumber(), currency),
            transfers_out_of_an_account: money(total.transfersOut.toNumber(), currency),
            leaving_with_transfers: money(total.out.plus(total.transfersOut).toNumber(), currency),
          })),
          by_account: [...byAccount].map(([id, total]) => {
            const { name, currency } = open.get(id)!;
            return {
              account: name,
              arriving_with_transfers: money(total.in.plus(total.transfersIn).toNumber(), currency),
              leaving_with_transfers: money(total.out.plus(total.transfersOut).toNumber(), currency),
            };
          }),
          expected: page.map(described),
          left_out_of_this_list: expected.length - page.length,
          skipped_by_the_person: skipped,
          never_came: neverCame,
          basis: NEVER_IN_A_BALANCE,
        };
        const line = (item: ReturnType<typeof described>): string =>
          `- ${item.date} · ${item.account} · ${item.label} · ${item.amount} · ${item.repeats}` +
          `${item.kind === 'transfer' ? ' · transfer' : ''}${item.status === 'upcoming' ? '' : ` · ${item.status}`}${item.note ? ` · ${item.note}` : ''}`;
        const lines = [
          `# Expected ${today} to ${until}`,
          ...body.totals.map(total =>
            `In ${total.in} · out ${total.out} (transfers left out) · transfers ${total.transfers_out_of_an_account} · leaving with transfers ${total.leaving_with_transfers}`),
          ...body.by_account.map(total =>
            `${total.account}, transfers counted: in ${total.arriving_with_transfers} · out ${total.leaving_with_transfers}`),
          '',
          ...(body.expected.length === 0 ? ['Nothing is expected in this time.'] : body.expected.map(line)),
          ...(body.left_out_of_this_list > 0 ? [`…and ${body.left_out_of_this_list} later ones; ask for fewer days to see them all.`] : []),
          ...(skipped.length > 0 ? ['', 'The person said to skip:', ...skipped.map(line)] : []),
          ...(neverCame.length > 0 ? ['', 'Expected over a week ago and never seen, so no longer counted:', ...neverCame.map(line)] : []),
          '',
          body.basis,
        ];
        return answered(body, lines, response_format);
      }));
    }
  );

  server.registerTool(
    'reckley_recurring_payments',
    {
      title: 'Recurring payments',
      description: `The regular payments and income the person has confirmed on the Recurring Payments page and that are still running: how much, how often, what each comes to in a year, when the next is expected, and the last change of price. Use it for "what subscriptions do I have", "what do my regular bills cost a year".

Only confirmed ones are here. The app may have found others the person has not answered yet; they are on the Recurring Payments page. Yearly totals are by currency and leave transfers out.`,
      inputSchema: z.strictObject({
        account_id: z.string().min(1).optional().describe('Only this open account'),
        response_format: responseFormat,
      }),
      annotations,
    },
    async ({ account_id, response_format }) => {
      const ready = await read(port, now, account_id);
      if ('content' in ready) return ready;
      const { today, open, ledger } = ready;
      const patterns = confirmedRecurringPatterns(ledger.transactions, ledger.confirmedKeys, localDate(today))
        .filter(pattern => (account_id === undefined ? open.has(pattern.accountId) : pattern.accountId === account_id));
      const figures = patternFigures(patterns, ledger.transactions);
      const next = new Map<string, string>();
      for (const item of selectExpectedItems({
        transactions: ledger.transactions, confirmedKeys: ledger.confirmedKeys, today, until: addDays(today, 400),
        says: ledger.says, compareLabels: byCodePoint,
      }).expected) {
        if (item.patternKey !== null && !next.has(item.patternKey)) next.set(item.patternKey, item.date);
      }
      const totals = new Map<string, { in: ReturnType<typeof toDecimal>; out: ReturnType<typeof toDecimal> }>();
      const rows = patterns.map(pattern => {
        const account = open.get(pattern.accountId)!;
        // A varying payment is shown at the forecast's figure, as its page does.
        const figure = pattern.amountsVary ? (figures.get(pattern.key) ?? pattern.amount) : pattern.amount;
        const yearly = pattern.amountsVary && !pattern.amount.isZero()
          ? pattern.annualEquivalent.dividedBy(pattern.amount).times(figure).toDecimalPlaces(2)
          : pattern.annualEquivalent;
        if (pattern.kind === 'payment') {
          const total = totals.get(account.currency) ?? { in: toDecimal(0), out: toDecimal(0) };
          total[pattern.direction] = total[pattern.direction].plus(yearly);
          totals.set(account.currency, total);
        }
        const signed = (amount: typeof figure): number => (pattern.direction === 'out' ? amount.negated() : amount).toNumber();
        return {
          yearlySize: yearly,
          described: {
            payee: pattern.description,
            account: account.name,
            amount: amountOf(signed(figure), pattern.amountsVary, account.currency),
            how_often: pattern.cadenceLabel,
            a_year: amountOf(signed(yearly), pattern.amountsVary, account.currency),
            next_expected: next.get(pattern.key) ?? null,
            kind: pattern.kind,
            payments_so_far: pattern.count,
            first: localDay(pattern.firstDate),
            last: localDay(pattern.lastDate),
            price_change: pattern.priceChange === null ? null : {
              from: money(signed(pattern.priceChange.from), account.currency),
              to: money(signed(pattern.priceChange.to), account.currency),
              when: localDay(pattern.priceChange.when),
            },
          },
        };
      }).sort((a, b) => b.yearlySize.comparedTo(a.yearlySize) || byCodePoint(a.described.payee, b.described.payee))
        .map(row => row.described);
      return withoutText(fitPage(rows, page => {
        const body = {
          yearly_totals: [...totals].map(([currency, total]) => ({
            currency, in: money(total.in.toNumber(), currency), out: money(total.out.toNumber(), currency),
          })),
          recurring: page,
          left_out_of_this_list: rows.length - page.length,
        };
        const lines = [
          '# Recurring payments the person has confirmed',
          ...body.yearly_totals.map(total => `A year: in ${total.in} · out ${total.out} (transfers left out)`),
          '',
          ...(page.length === 0
            ? ['None is confirmed. The person can confirm the ones the app has found on the Recurring Payments page.']
            : page.map(row =>
                `- ${row.payee} · ${row.account} · ${row.amount} ${row.how_often} · ${row.a_year} a year` +
                `${row.kind === 'transfer' ? ' · transfer' : ''}${row.next_expected ? ` · next ${row.next_expected}` : ''}` +
                `${row.price_change ? ` · was ${row.price_change.from} until ${row.price_change.when}` : ''}`)),
          ...(body.left_out_of_this_list > 0 ? [`…and ${body.left_out_of_this_list} smaller ones; ask about one account to see them all.`] : []),
        ];
        return answered(body, lines, response_format);
      }));
    }
  );
}
