/**
 * The demo's holdings engine, held to the cloud service's rules.
 *
 * `services/api/investmentService.ts` is the engine a person with an account
 * gets, and each rule below is one it keeps in the database. A demo that kept
 * different ones would be showing a product that does not exist.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { toDecimal } from '../utils/decimal';
import {
  DemoInvestmentService as engine,
  seedDemoInvestments,
  type DemoEventRow,
  type DemoHoldingRow,
  type DemoPriceRow,
} from './demoInvestments';

const OWNER = 'demo';

const holding = (over: Partial<DemoHoldingRow> = {}): DemoHoldingRow => ({
  id: 'h-1',
  account_id: 'acc-isa',
  symbol: 'FUND',
  name: 'A Fund',
  quantity: '100',
  cost_basis: '250.00',
  current_price: '3.1',
  currency: 'GBP',
  asset_type: 'mutual_fund',
  purchase_date: '2020-01-06',
  purchase_price: '2.5',
  last_updated: '2026-12-01T08:00:00.000Z',
  notes: null,
  ...over,
});

const trade = (over: Partial<DemoEventRow> = {}): DemoEventRow => ({
  id: 'e-1',
  account_id: 'acc-isa',
  symbol: 'FUND',
  security_name: 'A Fund',
  event_date: '2020-01-06',
  kind: 'buy',
  quantity: '100',
  price: '2.5',
  fees: '0',
  amount: '250',
  currency: 'GBP',
  source: 'import',
  source_ref: 'ref-1',
  ...over,
});

const price = (date: string, value: string, source: DemoPriceRow['source']): DemoPriceRow => ({
  symbol: 'FUND', price_date: date, price: value, currency: 'GBP', source,
});

describe('the demo’s holdings engine', () => {
  beforeEach(() => {
    seedDemoInvestments({
      holdings: [holding(), holding({ id: 'h-2', symbol: 'ABC', name: 'ABC plc', account_id: 'acc-sipp' })],
      events: [trade()],
      prices: [price('2020-01-06', '2.5', 'trade'), price('2026-12-01', '3.1', 'manual')],
    });
  });

  it('lists holdings by symbol, read through the app’s own mapper', async () => {
    const list = await engine.list(OWNER);
    expect(list.map(h => h.symbol)).toEqual(['ABC', 'FUND']);
    const fund = list[1];
    expect(fund?.averageCost.toString()).toBe('2.5');
    expect(fund?.marketValue?.toString()).toBe('310');
  });

  it('keeps what a visitor does apart from the seed it was given', async () => {
    const rows = [holding()];
    seedDemoInvestments({ holdings: rows, events: [], prices: [] });
    await engine.update(OWNER, 'h-1', { name: 'Renamed' });
    expect(rows[0]?.name).toBe('A Fund');
  });

  it('creates a holding born priced, its cost derived from units and unit cost', async () => {
    const made = await engine.create(OWNER, {
      accountId: 'acc-isa',
      symbol: ' new ',
      name: '',
      quantity: toDecimal('12.5'),
      averageCost: toDecimal('4.02'),
      currentPrice: toDecimal('4'),
      currency: 'GBP',
      purchaseDate: new Date('2026-11-03T00:00:00.000Z'),
    });
    expect(made.symbol).toBe('NEW');
    expect(made.name).toBe('NEW');
    expect(made.costBasis.toString()).toBe('50.25');
    expect(made.currentPrice?.toString()).toBe('4');
    expect(made.assetType).toBe('stock');
    expect((await engine.list(OWNER)).some(h => h.id === made.id)).toBe(true);
  });

  it('moves cost with units on an edit, and refuses a holding that is gone', async () => {
    const edited = await engine.update(OWNER, 'h-1', { quantity: toDecimal('40') });
    expect(edited.costBasis.toString()).toBe('100');
    expect(edited.averageCost.toString()).toBe('2.5');
    await expect(engine.update(OWNER, 'nope', { quantity: toDecimal('1') }))
      .rejects.toThrow('That holding no longer exists');
  });

  it('removes a holding', async () => {
    await engine.remove(OWNER, 'h-1');
    expect((await engine.list(OWNER)).map(h => h.id)).toEqual(['h-2']);
  });

  it('a quote reprices every row of its symbol and replaces the day’s price', async () => {
    seedDemoInvestments({
      holdings: [holding(), holding({ id: 'h-3', account_id: 'acc-sipp' })],
      events: [],
      prices: [price('2026-12-01', '3.1', 'manual')],
    });
    const updated = await engine.applyQuotes(OWNER, [
      { symbol: 'FUND', price: '3.3', asOf: '2026-12-01T16:30:00.000Z' },
      { symbol: 'NOBODY', price: '9', asOf: '2026-12-01T16:30:00.000Z' },
    ]);
    expect(updated).toBe(2);
    expect((await engine.list(OWNER)).map(h => h.currentPrice?.toString())).toEqual(['3.3', '3.3']);
    expect(await engine.listPrices(OWNER, 'FUND')).toEqual([
      { date: '2026-12-01', price: '3.3', source: 'quote', currency: 'GBP' },
    ]);
    // A quote for something nobody holds is not this ledger's history.
    expect(await engine.listPrices(OWNER, 'NOBODY')).toEqual([]);
  });

  it('an imported price fills a gap and never overwrites a day already priced', async () => {
    const written = await engine.importPriceHistory(OWNER, [
      { symbol: 'FUND', date: '2026-12-01', price: '99', currency: 'GBP' },
      { symbol: 'FUND', date: '2023-06-27', price: '2.9', currency: 'GBP' },
    ]);
    expect(written).toBe(1);
    expect(await engine.listPrices(OWNER, 'FUND')).toEqual([
      { date: '2020-01-06', price: '2.5', source: 'trade', currency: 'GBP' },
      { date: '2023-06-27', price: '2.9', source: 'import', currency: 'GBP' },
      { date: '2026-12-01', price: '3.1', source: 'manual', currency: 'GBP' },
    ]);
  });

  it('a typed price overwrites its day, and moves the snapshot only when it is the newest', async () => {
    await engine.recordManualPrice(OWNER, { symbol: 'FUND', date: '2020-01-06', price: '2.6', currency: 'GBP' });
    let fund = (await engine.list(OWNER)).find(h => h.symbol === 'FUND');
    expect(fund?.currentPrice?.toString()).toBe('3.1');
    expect((await engine.listPrices(OWNER, 'FUND'))[0]).toEqual(
      { date: '2020-01-06', price: '2.6', source: 'manual', currency: 'GBP' },
    );

    await engine.recordManualPrice(OWNER, { symbol: 'FUND', date: '2026-12-01', price: '3.4', currency: 'GBP' });
    fund = (await engine.list(OWNER)).find(h => h.symbol === 'FUND');
    expect(fund?.currentPrice?.toString()).toBe('3.4');
    expect(fund?.lastUpdated?.toISOString()).toBe('2026-12-01T00:00:00.000Z');
  });

  it('imports a trade once, however many times its file is read', async () => {
    const draft = {
      accountId: 'acc-isa', symbol: 'FUND', securityName: 'A Fund', date: '2021-03-01', kind: 'buy' as const,
      quantity: '10', price: '2.7', fees: null, amount: '27', currency: 'GBP', sourceRef: 'ref-2',
    };
    expect(await engine.importEvents(OWNER, [draft])).toBe(1);
    expect(await engine.importEvents(OWNER, [draft])).toBe(0);
    expect((await engine.listEvents(OWNER, 'acc-isa')).map(e => e.date)).toEqual(['2020-01-06', '2021-03-01']);
  });

  it('records a typed trade as a second trade, even an identical one', async () => {
    const draft = {
      accountId: 'acc-isa', symbol: 'FUND', securityName: 'A Fund', date: '2022-02-02', kind: 'sell' as const,
      quantity: '5', price: '3', fees: '1', amount: '14', currency: 'GBP',
    };
    await engine.recordEvent(OWNER, draft);
    await engine.recordEvent(OWNER, draft);
    const all = await engine.listAllEvents(OWNER);
    expect(all).toHaveLength(3);
    expect(all.filter(e => e.source === 'manual')).toHaveLength(2);
    expect(await engine.listEvents(OWNER, 'acc-sipp')).toEqual([]);
  });

  it('keeps a split’s old side and a reinvested dividend’s kind, as the table does', async () => {
    const base = {
      accountId: 'acc-isa', symbol: 'FUND', securityName: 'A Fund', fees: null, currency: 'GBP',
    };
    await engine.recordEvent(OWNER, {
      ...base, date: '2022-03-01', kind: 'reinvest', quantity: '2', price: '3', amount: '6',
    });
    await engine.recordEvent(OWNER, {
      ...base, date: '2022-04-01', kind: 'split', quantity: '2', price: null, amount: '0', splitFrom: '1',
    });
    const recorded = (await engine.listEvents(OWNER, 'acc-isa')).filter(e => e.source === 'manual');
    expect(recorded.map(e => [e.kind, e.splitFrom])).toEqual([['reinvest', null], ['split', '1']]);
    const split = recorded[1];
    expect((await engine.deleteEvent(OWNER, split.id)).kind).toBe('split');
  });

  it('moves a trade’s own price with it, and leaves a stronger price where it is', async () => {
    const moved = await engine.moveEventDate(OWNER, 'e-1', '2020-01-09');
    expect(moved).toEqual({ previousDate: '2020-01-06' });
    expect((await engine.listPrices(OWNER, 'FUND')).map(p => [p.date, p.source])).toEqual([
      ['2020-01-09', 'trade'],
      ['2026-12-01', 'manual'],
    ]);

    // Onto a day somebody typed a price for: the typed price stays.
    await engine.moveEventDate(OWNER, 'e-1', '2026-12-01');
    expect(await engine.listPrices(OWNER, 'FUND')).toEqual([
      { date: '2026-12-01', price: '3.1', source: 'manual', currency: 'GBP' },
    ]);
    await expect(engine.moveEventDate(OWNER, 'nope', '2020-01-01')).rejects.toThrow('That trade no longer exists.');
  });

  it('deletes a trade and its price, unless another trade of that day still asserts it', async () => {
    seedDemoInvestments({
      holdings: [holding()],
      events: [trade(), trade({ id: 'e-2', source_ref: 'ref-2', quantity: '5', amount: '12.5' })],
      prices: [price('2020-01-06', '2.5', 'trade')],
    });
    expect(await engine.deleteEvent(OWNER, 'e-2')).toEqual(
      { date: '2020-01-06', kind: 'buy', quantity: '5', amount: '12.5', symbol: 'FUND' },
    );
    expect(await engine.listPrices(OWNER, 'FUND')).toHaveLength(1);

    await engine.deleteEvent(OWNER, 'e-1');
    expect(await engine.listPrices(OWNER, 'FUND')).toEqual([]);
    await expect(engine.deleteEvent(OWNER, 'e-1')).rejects.toThrow('That trade no longer exists.');
  });

  it('erases one position’s trades and nobody else’s', async () => {
    seedDemoInvestments({
      holdings: [holding()],
      events: [trade(), trade({ id: 'e-2', source_ref: 'ref-2', account_id: 'acc-sipp' })],
      prices: [],
    });
    await engine.deleteEventsFor(OWNER, 'acc-isa', 'FUND');
    expect((await engine.listAllEvents(OWNER)).map(e => e.id)).toEqual(['e-2']);
  });

  it('lists every price, oldest first, with its symbol', async () => {
    expect(await engine.listAllPrices(OWNER)).toEqual([
      { symbol: 'FUND', date: '2020-01-06', price: '2.5', currency: 'GBP' },
      { symbol: 'FUND', date: '2026-12-01', price: '3.1', currency: 'GBP' },
    ]);
  });
});
