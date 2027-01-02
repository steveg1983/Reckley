/**
 * Net worth as Claude gives it, beside the Dashboard's and the Net Worth
 * report's: investments at their prices, other currencies at their rates.
 * Every account and figure invented.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { createMcpHandler } from '@modelcontextprotocol/server';
import type { LoadRates } from '../../../../api/_lib/flow-rates';
import type { InvestmentLedger } from '../../../../api/_lib/investment-ledger';
import { pricesBetween } from '../../../../api/_lib/mcp/investmentWorth';
import type { PortAccount } from '../../../../api/_lib/mcp/port';
import { READ_SCOPE, createReckleyServer } from '../../../../api/_lib/mcp/server';
import type { Account, Transaction } from '../../../types';
import type { InvestmentEvent } from '../../../services/investments/events';
import { buildInvestmentValuation } from '../../../services/investments/investmentValuation';
import { toDecimal } from '../../../utils/decimal';
import { buildNetWorthSnapshots } from '../../../utils/netWorthSeries';
import { accounts, fakePort } from './fakePort';

const NOW = new Date('2026-10-20T10:00:00.000Z');

const account = (id: string, type: string, currency: string, opening: number, balance: number): PortAccount =>
  ({ ...accounts[1], id, name: id, type, currency, openingBalance: opening, openingBalanceDate: '2026-01-01', balance });
// Bought for 1,000 with cash; a dollar loan; a later payment into cash.
const ledger = [
  account('cash', 'checking', 'GBP', 1500, 700),
  account('isa', 'investment', 'GBP', 0, 1000),
  account('dollar-loan', 'loan', 'USD', -400, -400),
];
const move = (id: string, accountId: string, date: string, amount: number): Transaction => ({
  id, accountId, date: new Date(`${date}T00:00:00.000Z`), amount, description: id, category: 'det-groceries',
  type: amount < 0 ? 'expense' : 'income',
});
const transactions = [move('out', 'cash', '2026-02-10', -1000), move('in', 'isa', '2026-02-10', 1000), move('pay', 'cash', '2026-08-03', 200)];
const bought: InvestmentEvent = {
  id: 'e1', accountId: 'isa', symbol: 'ABC.L', securityName: 'Alphabet Soup', date: '2026-02-10', kind: 'buy', quantity: '100',
  price: '10', fees: null, amount: '1000', currency: 'GBP', source: 'manual', splitFrom: null,
};
const price = (date: string, amount: string) => ({ symbol: 'ABC.L', date, price: amount, currency: 'GBP' });
const investments: InvestmentLedger = {
  holdings: [], events: [bought],
  prices: [price('2026-02-10', '10'), price('2026-05-20', '8'), price('2026-07-31', '11'), price('2026-10-19', '12.5')],
};
/** Two dollars to the pound until June, then 1.6. */
const perPound = (date: Date, currency: string): number => (currency === 'GBP' ? 1 : date < new Date(2026, 5, 1) ? 2 : 1.6);
const rates: LoadRates = async () => perPound;

type Over = NonNullable<Parameters<typeof fakePort>[0]>;
let close: (() => Promise<void>) | null = null;
afterEach(async () => { await close?.(); close = null; });

async function ask(name: string, args: Record<string, unknown> = {}, loadRates: LoadRates = rates, over: Over = {}): Promise<string> {
  await close?.();
  const port = fakePort({ accounts: ledger, transactions, splits: [], investments, ...over });
  const handler = createMcpHandler(() => createReckleyServer({ port, scopes: [READ_SCOPE], now: () => NOW, loadRates }));
  const client = new Client({ name: 'spec', version: '1.0.0' }, { versionNegotiation: { mode: 'auto' } });
  await client.connect(new StreamableHTTPClientTransport(new URL('http://spec.internal/mcp'), {
    fetch: (url, init) => handler.fetch(new Request(url, init)),
  }));
  close = () => client.close();
  const [block] = (await client.callTool({ name, arguments: args })).content;
  return block.type === 'text' ? block.text : '';
}
const json = async (...[name, args, loadRates, over]: Parameters<typeof ask>) =>
  JSON.parse(await ask(name, { ...args, response_format: 'json' }, loadRates, over));

describe('net worth with investments and more than one currency', () => {
  it('is the Dashboard’s figure today, with each currency apart', async () => {
    const body = await json('reckley_net_worth');
    // 700 cash, 100 units at 12.50, and 400 dollars owed at 1.6.
    expect(body.total).toMatchObject({ currency: 'GBP', assets: '1950.00 GBP', liabilities: '250.00 GBP', net_worth: '1700.00 GBP' });
    expect(body.currencies.map((row: Record<string, string>) => row.net_worth)).toEqual(['1950.00 GBP', '-400.00 USD']);
    expect(await ask('reckley_net_worth')).toContain('Everything in GBP: own 1950.00 GBP, owe 250.00 GBP, net 1700.00 GBP');
  });

  it('is the Net Worth report’s own line at every point', async () => {
    const valuation = buildInvestmentValuation(investments.events, [], investments.prices);
    const report = buildNetWorthSnapshots(
      ledger.map((row): Account => ({
        id: row.id, name: row.name, type: 'current', balance: row.balance, currency: row.currency, lastUpdated: NOW,
        openingBalance: row.openingBalance, openingBalanceDate: new Date('2026-01-01T00:00:00.000Z'),
      })),
      transactions, { from: new Date(2026, 0, 1), to: new Date(2026, 9, 20) }, NOW,
      { at: date => ({ factors: new Map([['dollar-loan', toDecimal(1).dividedBy(perPound(date, 'USD'))]]), unconverted: [] }), unconverted: [] },
      valuation.deltaAt
    );
    const body = await json('reckley_net_worth_series', { from: '2026-01-01', to: '2026-10-20' });
    expect(body.currencies).toHaveLength(1);
    expect(body.currencies[0].points.map((point: Record<string, string>) => [point.assets, point.liabilities, point.net_worth]))
      .toEqual(report.map(point => [point.assets, point.liabilities, point.netWorth].map(figure => `${figure.toFixed(2)} GBP`)));
    expect(report.length).toBeGreaterThan(5);
  });

  it('adds nothing in as it stands when there is no rate', async () => {
    const none: LoadRates = async () => null;
    const today = await json('reckley_net_worth', {}, none);
    expect(today).not.toHaveProperty('total');
    expect(today.notes.join(' ')).toMatch(/There is no total: no exchange rate for USD/);
    const over = await json('reckley_net_worth_series', { from: '2026-10-01', to: '2026-10-20' }, none);
    expect(over.currencies.map((line: { currency: string }) => line.currency)).toEqual(['GBP', 'USD']);
    expect(over.notes.join(' ')).toMatch(/One line for each currency/);
  });

  it('keeps one line when the account with no rate is empty', async () => {
    const empty = [...ledger.slice(0, 2), account('empty', 'savings', 'XAU', 0, 0)];
    const body = await json('reckley_net_worth_series', { from: '2026-10-01', to: '2026-10-20' }, async () => null, { accounts: empty });
    expect(body.currencies.map((line: { currency: string }) => line.currency)).toEqual(['GBP']);
  });

  it('counts investments at cost and says so when they could not be read whole', async () => {
    const body = await json('reckley_net_worth', {}, rates, { investments: null });
    expect(body.total.net_worth).toBe('1450.00 GBP');
    expect(body.notes.join(' ')).toMatch(/counted here at what was paid for them/);
    expect(await ask('reckley_list_accounts', {}, rates, { investments: null })).toMatch(/counted here at what was paid for them/);
  });
});

describe('an account’s register and its worth', () => {
  it('gives both for an investment account, and one for the rest', async () => {
    const { accounts: rows } = await json('reckley_list_accounts');
    expect(rows.find((row: { id: string }) => row.id === 'isa')).toMatchObject({ balance: '1000.00 GBP', worth: '1250.00 GBP' });
    expect(rows.find((row: { id: string }) => row.id === 'cash')).not.toHaveProperty('worth');
    expect(await ask('reckley_list_accounts')).toContain('1000.00 GBP in its register, worth 1250.00 GBP');
  });

  it('gives the worth on a past day, at that day’s price', async () => {
    const { accounts: rows } = await json('reckley_list_accounts', { as_of: '2026-06-15' });
    expect(rows.find((row: { id: string }) => row.id === 'isa')).toMatchObject({ balance: '1000.00 GBP', worth: '800.00 GBP' });
  });

  it('says how an investment account’s worth moved over a period', async () => {
    const body = await json('reckley_account_activity', { account_id: 'isa', from: '2026-06-01', to: '2026-10-20' });
    expect(body).toMatchObject({ change: '0.00 GBP', worth_at_start: '800.00 GBP', worth_at_end: '1250.00 GBP', change_in_worth: '450.00 GBP' });
  });
});

describe('the prices that value a span of days', () => {
  it('keeps what is inside it and the newest before it', () => {
    expect(pricesBetween(investments.prices, '2026-06-01', '2026-08-31').map(point => point.date)).toEqual(['2026-05-20', '2026-07-31']);
    expect(pricesBetween(investments.prices, '2026-10-20', '2026-10-20').map(point => point.date)).toEqual(['2026-10-19']);
  });
});
