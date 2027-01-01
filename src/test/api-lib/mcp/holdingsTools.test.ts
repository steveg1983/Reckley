/**
 * Investments, as Claude is given them, through a real MCP client. Worth, cost
 * and gain are checked against the code the Holdings report and the Investments
 * page run. Every holding and figure invented.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { createMcpHandler } from '@modelcontextprotocol/server';
import type { LoadRates } from '../../../../api/_lib/flow-rates';
import type { InvestmentLedger } from '../../../../api/_lib/investment-ledger';
import type { PortAccount } from '../../../../api/_lib/mcp/port';
import { READ_SCOPE, createReckleyServer } from '../../../../api/_lib/mcp/server';
import type { InvestmentEvent } from '../../../services/investments/events';
import { toHoldings } from '../../../services/investments/holding';
import { buildHoldingsAsAt } from '../../../services/investments/holdingsAsAt';
import { accounts, fakePort } from './fakePort';

const NOW = new Date('2026-10-20T10:00:00.000Z');

const portfolio = (id: string, name: string, balance: number, over: Partial<PortAccount> = {}): PortAccount =>
  ({ ...accounts[1], id, name, type: 'investment', balance, openingBalance: balance, ...over });
const ISA = portfolio('isa', 'Sample ISA', 1600);
const ISA_CASH = portfolio('isa-cash', 'Sample ISA (Cash)', 250, { type: 'cash', parentAccountId: 'isa' });
const PENSION = portfolio('pension', 'Sample Pension', 400);

let next = 0;
const trade = (over: Partial<InvestmentEvent>): InvestmentEvent => ({
  id: `e${(next += 1)}`, accountId: 'isa', symbol: 'ABC.L', securityName: 'Alphabet Soup', date: '2026-01-05', kind: 'buy',
  quantity: '100', price: '10', fees: null, amount: '1000', currency: 'GBP', source: 'manual', splitFrom: null, ...over,
});
const price = (symbol: string, date: string, amount: string, currency = 'GBP') => ({ symbol, date, price: amount, currency });

/** 100 units at 1,000 and 50 at 600 that no price is known for, and the first again in the pension. */
const investments: InvestmentLedger = {
  holdings: [],
  events: [
    trade({}),
    trade({ symbol: null, securityName: 'Sample Note', quantity: '50', price: null, amount: '600', date: '2026-02-01' }),
    trade({ accountId: 'pension', quantity: '40', amount: '400', date: '2026-03-01' }),
  ],
  prices: [price('ABC.L', '2026-06-30', '9'), price('ABC.L', '2026-10-19', '12')],
};

type Over = NonNullable<Parameters<typeof fakePort>[0]>;
let close: (() => Promise<void>) | null = null;
afterEach(async () => { await close?.(); close = null; });

async function ask(name: string, args: Record<string, unknown> = {}, over: Over = {}, loadRates?: LoadRates) {
  await close?.();
  const port = fakePort({ accounts: [ISA, ISA_CASH, PENSION], investments, ...over });
  const handler = createMcpHandler(() => createReckleyServer({ port, scopes: [READ_SCOPE], now: () => NOW, loadRates }));
  const client = new Client({ name: 'spec', version: '1.0.0' }, { versionNegotiation: { mode: 'auto' } });
  await client.connect(new StreamableHTTPClientTransport(new URL('http://spec.internal/mcp'), {
    fetch: (url, init) => handler.fetch(new Request(url, init)),
  }));
  close = () => client.close();
  const result = await client.callTool({ name, arguments: args });
  const [block] = result.content;
  return { text: block.type === 'text' ? block.text : '', isError: result.isError === true };
}
const json = async (...[name, args, over, rates]: Parameters<typeof ask>) =>
  JSON.parse((await ask(name, { ...args, response_format: 'json' }, over, rates)).text);

const HOLDINGS = 'reckley_investment_holdings';
const TRADES = 'reckley_investment_trades';

describe('reckley_investment_holdings', () => {
  it('is the Holdings report’s own worth, cost and gain, largest first', async () => {
    const screen = buildHoldingsAsAt(investments.events, [], investments.prices, '2026-10-20').positions;
    const body = await json(HOLDINGS);
    expect(body.holdings.map((row: Record<string, string>) => [row.holding, row.portfolio, row.value, row.gain, row.gain_percent])).toEqual([
      ['Alphabet Soup (ABC.L)', 'Sample ISA', '1200.00 GBP', '200.00 GBP', '20.0%'],
      ['Alphabet Soup (ABC.L)', 'Sample Pension', '480.00 GBP', '80.00 GBP', '20.0%'],
      ['Sample Note', 'Sample ISA', null, null, null],
    ]);
    const worth = screen.reduce((sum, row) => sum + (row.value?.toNumber() ?? 0), 0);
    expect(body.all_holdings_below.value).toBe(`${worth.toFixed(2)} GBP`);
    expect(body.holdings[0]).toMatchObject({ units: '100', price: '12 GBP', price_date: '2026-10-19', share_of_everything_held: '71.4%' });
  });

  it('never reads a holding with no price as a loss of what it cost', async () => {
    const { all_holdings_below: total } = await json(HOLDINGS);
    expect(total).toEqual({
      value: '1680.00 GBP', cost: '1400.00 GBP', gain: '280.00 GBP', gain_percent: '20.0%', cost_of_holdings_with_no_price: '600.00 GBP',
    });
  });

  it('gives each portfolio with its cash, and all of them together', async () => {
    const body = await json(HOLDINGS);
    // The ledger carries the ISA at 1,600 cost; its price has added 200.
    expect(body.portfolios.map((row: Record<string, string>) => [row.portfolio, row.worth_with_cash, row.cash_accounts])).toEqual([
      ['Sample ISA', '2050.00 GBP', '250.00 GBP'],
      ['Sample Pension', '480.00 GBP', '0.00 GBP'],
    ]);
    expect(body.all_portfolios).toEqual({ worth_with_cash: '2530.00 GBP', cash_accounts: '250.00 GBP' });
  });

  it('keeps money left in the portfolio itself apart from its cash accounts', async () => {
    const body = await json(HOLDINGS, { account_id: 'isa' }, { accounts: [{ ...ISA, balance: 1630 }, ISA_CASH] });
    expect(body.portfolios[0]).toMatchObject({
      worth_with_cash: '2080.00 GBP', cash_accounts: '250.00 GBP', in_the_portfolio_beyond_its_holdings: '30.00 GBP',
    });
  });

  it('adds up one share held in two portfolios', async () => {
    const body = await json(HOLDINGS, { holding: 'alphabet' });
    expect(body.held_in_more_than_one_portfolio).toEqual([expect.objectContaining({
      holding: 'Alphabet Soup (ABC.L)', portfolios: 2, units: '140', value: '1680.00 GBP', gain: '280.00 GBP',
    })]);
    expect(body).not.toHaveProperty('portfolios');
  });

  it('answers for one portfolio when asked about its cash account', async () => {
    const body = await json(HOLDINGS, { account_id: 'isa-cash' });
    expect(body.holdings).toHaveLength(2);
    expect(body.portfolios).toHaveLength(1);
    expect(body).not.toHaveProperty('all_portfolios');
  });

  it('values a past day at that day’s price, and says cash is not in it', async () => {
    const body = await json(HOLDINGS, { as_of: '2026-07-15' });
    expect(body.holdings[0]).toMatchObject({ value: '900.00 GBP', gain: '-100.00 GBP', price_date: '2026-06-30' });
    expect(body).not.toHaveProperty('portfolios');
    expect(body.basis).toMatch(/Cash is not included for a past day/);
    expect((await ask(HOLDINGS, { as_of: '2026-10-21' })).text).toMatch(/is after today/);
  });

  it('converts at the rate for the day, or gives no total and names the currency', async () => {
    const abroad: Over = {
      accounts: [ISA, portfolio('us', 'Sample Dollars', 500, { currency: 'USD' })],
      investments: {
        events: [trade({}), trade({ accountId: 'us', symbol: 'XYZ', securityName: 'Xylophones', quantity: '10', amount: '500', currency: 'USD' })],
        prices: [price('ABC.L', '2026-10-19', '12'), price('XYZ', '2026-10-19', '60', 'USD')],
      },
    };
    const body = await json(HOLDINGS, {}, abroad, async () => (_date, currency) => (currency === 'USD' ? 2 : 1));
    expect(body.all_holdings_below).toMatchObject({ value: '1500.00 GBP', cost: '1250.00 GBP', gain: '250.00 GBP' });
    expect(body.holdings[1]).toMatchObject({ value: '600.00 USD', share_of_everything_held: '20.0%' });

    const without = await json(HOLDINGS, {}, abroad, async () => null);
    expect(without.all_holdings_below).toEqual({ no_total: 'No total: there is no exchange rate for USD.' });
    expect(without.holdings.map((row: Record<string, string>) => row.value)).toEqual(['1200.00 GBP', '600.00 USD']);
  });

  it('says when a live price is old, and when the person sets the price', async () => {
    const over = (symbol: string): Over => ({
      investments: { events: [trade({ symbol })], prices: [price(symbol, '2026-09-20', '12')] },
    });
    expect((await ask(HOLDINGS, {}, over('ABC.L'))).text).toMatch(/this price is 30 days old/);
    expect((await ask(HOLDINGS, {}, over('EXAMPLE 9.5% NOTE 32'))).text).toMatch(/a price the person sets/);
  });

  it('reads a holding added without its trades', async () => {
    const holdings = toHoldings([{ id: 'h1', account_id: 'isa', symbol: 'DEF.L', name: 'Deft', quantity: '4', cost_basis: '100', currency: 'GBP' }]);
    const body = await json(HOLDINGS, {}, { investments: { holdings, prices: [price('DEF.L', '2026-10-19', '30')] } });
    expect(body.holdings[0]).toMatchObject({ holding: 'Deft (DEF.L)', value: '120.00 GBP', gain: '20.00 GBP' });
  });

  it('refuses an unknown account, a name nobody holds, and investments not read whole', async () => {
    expect(await ask(HOLDINGS, { account_id: 'nope' })).toMatchObject({ isError: true });
    expect((await ask(HOLDINGS, { holding: 'zebra' })).text).toMatch(/Nothing held on 2026-10-20/);
    expect((await ask(HOLDINGS, {}, { investments: null })).text).toMatch(/could not be read in full/);
    expect((await ask(TRADES, {}, { investments: null })).text).toMatch(/could not be read in full/);
  });

  it('keeps every holding in the totals when the list is too long to give', async () => {
    const events = Array.from({ length: 400 }, (_, n) => trade({ symbol: `S${n}`, securityName: `Share number ${n}`, quantity: '1', amount: '1' }));
    const body = await json(HOLDINGS, {}, { investments: { events, prices: events.map(event => price(event.symbol!, '2026-10-19', '2')) } });
    expect(body.left_out_of_this_list).toBe(400 - body.holdings.length);
    expect(body.left_out_of_this_list).toBeGreaterThan(0);
    expect(body.all_holdings_below.value).toBe('800.00 GBP');
  });
});

describe('reckley_investment_trades', () => {
  const traded: Over = {
    investments: {
      events: [
        trade({ amount: '1010', fees: '10' }),
        trade({ kind: 'split', quantity: '2', splitFrom: '1', amount: '0', price: null, date: '2026-02-01' }),
        trade({ kind: 'sell', quantity: '50', price: '8', amount: '400', date: '2026-03-01' }),
        trade({ kind: 'reinvest', quantity: '5', price: '8', amount: '40', date: '2026-04-01' }),
        trade({ kind: 'write_off', quantity: '5', price: null, amount: '0', date: '2026-05-01' }),
      ],
    },
  };

  it('gives the gain on a sale from the average cost, whatever dates are asked for', async () => {
    const body = await json(TRADES, { from: '2026-03-01', to: '2026-03-31' }, traded);
    // 1,010 over 200 units after the split is 5.05 each; 50 of them cost 252.50.
    expect(body.trades).toEqual([expect.objectContaining({
      what: 'sold', units: '50', money: '400.00 GBP', gain: '147.50 GBP', units_held_after: '150',
    })]);
    expect(body.totals).toEqual([expect.objectContaining({ bought: '0.00 GBP', sold: '400.00 GBP', gain_on_sales: '147.50 GBP' })]);
  });

  it('lists every kind, newest first', async () => {
    const body = await json(TRADES, { holding: 'abc' }, traded);
    expect(body.trades.map((row: Record<string, string>) => row.what)).toEqual(
      ['written off', 'dividend taken as new shares', 'sold', 'share split', 'bought']);
    expect(body.trades[3].units).toBe('2 for every 1');
    expect(body.trades[4]).toMatchObject({ charges: '10.00 GBP', money: '1010.00 GBP', gain: null });
    expect((await ask(TRADES, {}, traded)).text).toMatch(/not a tax calculation/);
    expect((await ask(TRADES, { account_id: 'pension' }, traded)).text).toMatch(/No trades are recorded/);
  });
});
