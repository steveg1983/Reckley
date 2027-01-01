/**
 * What is coming, as Claude is given it, through a real MCP client. Each
 * figure is checked against the code the Forecast tab and Recurring Payments
 * run, so an answer cannot drift from the screen. Every figure invented.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { openLedgerTools, type LedgerTools } from '../../../../api/_lib/assistant/ledgerTools';
import type { ForecastLedger } from '../../../../api/_lib/forecast-ledger';
import { forecastBalance } from '../../../utils/balanceForecast';
import { addDays, selectExpectedItems } from '../../../utils/expectedItems';
import { todayIsoDay } from '../../../utils/futureDate';
import { normalisePayeeKey } from '../../../utils/recurringDetection';
import { recurringAnswerKey } from '../../../utils/recurringAnswerKey';
import type { ExpectedPlanItem, Transaction } from '../../../types';
import type { PortAccount } from '../../../../api/_lib/mcp/port';
import { accounts, fakePort } from './fakePort';

const TODAY = todayIsoDay();
const order = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

const pay = (id: string, daysAgo: number, amount: number, description: string, accountId = 'acc-current'): Transaction => ({
  id, accountId, description, amount, date: new Date(`${addDays(TODAY, -daysAgo)}T00:00:00.000Z`),
  type: amount < 0 ? 'expense' : 'income', category: 'det-phone',
});
/** Weekly, the next due in two days. */
const weekly = (name: string, amount: number, accountId?: string): Transaction[] =>
  [5, 12, 19, 26].map(ago => pay(`${name}-${ago}`, ago, amount, name, accountId));
const key = (name: string, direction: 'in' | 'out', accountId = 'acc-current'): string =>
  recurringAnswerKey(accountId, direction, normalisePayeeKey(name));

const byHand = (over: Partial<ExpectedPlanItem>): ExpectedPlanItem => ({
  id: 'hand-1', accountId: 'acc-current', counterpartAccountId: null, description: 'Boiler service', amountMinor: 9000,
  direction: 'out', categoryId: null, firstDate: addDays(TODAY, 6), repeats: 'none', endsOn: null, ...over,
});

const warned: PortAccount[] = accounts.map(account => account.id === 'acc-current'
  ? { ...account, openingBalance: 300, lowBalanceAlertEnabled: true, lowBalanceThreshold: 200 } : account);

let tools: LedgerTools | null = null;
afterEach(async () => { await tools?.close(); tools = null; });

type Over = NonNullable<Parameters<typeof fakePort>[0]>;
async function ask(name: string, args: Record<string, unknown>, over: Over): Promise<{ text: string; isError: boolean }> {
  tools = await openLedgerTools(fakePort(over));
  return tools.call(name, args);
}
const json = async (name: string, args: Record<string, unknown>, over: Over) =>
  JSON.parse((await ask(name, { ...args, response_format: 'json' }, over)).text);

const transactions = [...weekly('GYM CLUB', -20), ...weekly('CHOIR', -3)];
const forecast: Partial<ForecastLedger> = {
  confirmedKeys: new Set([key('GYM CLUB', 'out')]),
  handMade: [byHand({})],
  pendingTotals: new Map([['acc-current', -10]]),
};

describe('reckley_balance_forecast', () => {
  it('is the Forecast tab’s own forecast, with the day it passes the warning', async () => {
    const until = addDays(TODAY, 14);
    const expected = selectExpectedItems({
      transactions, confirmedKeys: forecast.confirmedKeys!, today: TODAY, until, accountId: 'acc-current',
      handMade: forecast.handMade, compareLabels: order,
    });
    const screen = forecastBalance({
      account: warned[0], transactions, expected: expected.expected, pendingTotal: -10, today: TODAY, until, compareLabels: order,
    });
    // 300, less 80 and 12 paid, less 10 pending; then 20, 90 and 20 to come.
    expect(screen.startingBalance).toBe(198);

    const body = await json('reckley_balance_forecast', { account_id: 'acc-current', days: 14 }, { accounts: warned, transactions, forecast });
    expect(body.balance_today).toBe('208.00 GBP');
    expect(body.pending_at_the_bank).toBe('-10.00 GBP');
    expect(body.payments.map((line: { label: string; balance_after: string }) => [line.label, line.balance_after])).toEqual([
      ['GYM CLUB', '178.00 GBP'], ['Boiler service', '88.00 GBP'], ['GYM CLUB', '68.00 GBP'],
    ]);
    expect(body.payments).toHaveLength(screen.lines.length);
    expect(body.lowest.balance).toBe(`${screen.lowest.balance.toFixed(2)} GBP`);
    expect(body.first_day_past_warning).toBe(screen.firstPastWarning);
    expect(body.basis).toMatch(/everyday spending is not predicted/);
  });

  it('says when there is nothing to forecast from', async () => {
    const { text } = await ask('reckley_balance_forecast', { account_id: 'acc-savings' }, { transactions: [] });
    expect(text).toMatch(/Nothing is expected in this account/);
  });

  it('refuses a closed account, an unknown one, and a ledger not read whole', async () => {
    expect((await ask('reckley_balance_forecast', { account_id: 'acc-old' }, {})).text).toMatch(/Old Card is closed/);
    await tools?.close();
    expect((await ask('reckley_balance_forecast', { account_id: 'nope' }, {})).isError).toBe(true);
    await tools?.close();
    const unread = await ask('reckley_balance_forecast', { account_id: 'acc-current' }, { forecast: null });
    expect(unread.isError).toBe(true);
    expect(unread.text).toMatch(/could not be read in full/);
  });
});

describe('reckley_expected_payments', () => {
  it('lists every open account’s, and adds the transfers up apart', async () => {
    const body = await json('reckley_expected_payments', { days: 7 }, {
      transactions: [...transactions, ...weekly('OLD CLUB', -7, 'acc-old')],
      forecast: {
        confirmedKeys: new Set([key('GYM CLUB', 'out'), key('OLD CLUB', 'out', 'acc-old')]),
        handMade: [
          byHand({}),
          byHand({ id: 'hand-2', description: 'To savings', amountMinor: 5000, counterpartAccountId: 'acc-savings', firstDate: addDays(TODAY, 3) }),
        ],
      },
    });
    const labels = body.expected.map((item: { label: string; account: string }) => `${item.label} / ${item.account}`);
    expect(labels).toEqual(expect.arrayContaining(['GYM CLUB / Current Account', 'To savings / Current Account', 'To savings / Savings']));
    expect(labels.join()).not.toContain('OLD CLUB');
    expect(body.totals).toEqual([{
      currency: 'GBP', in: '0.00 GBP', out: '110.00 GBP',
      transfers_out_of_an_account: '50.00 GBP', leaving_with_transfers: '160.00 GBP',
    }]);
    // The savings side arrives; it is not a second payment.
    expect(body.by_account).toEqual(expect.arrayContaining([
      { account: 'Current Account', arriving_with_transfers: '0.00 GBP', leaving_with_transfers: '160.00 GBP' },
      { account: 'Savings', arriving_with_transfers: '50.00 GBP', leaving_with_transfers: '0.00 GBP' },
    ]));
  });

  it('leaves out what the person skipped, and says so', async () => {
    const { text } = await ask('reckley_expected_payments', { days: 7 }, {
      transactions: [],
      forecast: {
        handMade: [byHand({})],
        says: [{ id: 's', say: 'skip', amountMinor: null, accountId: 'acc-current', patternSubject: null, expectedItemId: 'hand-1', occurrenceDate: addDays(TODAY, 6) }],
      },
    });
    expect(text).toContain('Nothing is expected in this time.');
    expect(text).toMatch(/said to skip:\n- .*Boiler service/);
  });
});

describe('reckley_recurring_payments', () => {
  it('holds only what was confirmed and still runs, with a year of it', async () => {
    const body = await json('reckley_recurring_payments', {}, { transactions, forecast });
    expect(body.recurring).toHaveLength(1);
    expect(body.recurring[0]).toMatchObject({
      payee: 'GYM CLUB', account: 'Current Account', amount: '-20.00 GBP', how_often: 'weekly',
      next_expected: addDays(TODAY, 2), payments_so_far: 4,
    });
    expect(body.yearly_totals).toEqual([{ currency: 'GBP', in: '0.00 GBP', out: body.recurring[0].a_year.slice(1) }]);
  });

  it('says where to confirm them when none is', async () => {
    expect((await ask('reckley_recurring_payments', {}, { transactions })).text).toMatch(/None is confirmed/);
  });
});
