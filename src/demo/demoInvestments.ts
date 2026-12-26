/**
 * The demo's holdings, trades and prices: held in memory, and answered in the
 * shape the cloud's holdings service answers in.
 *
 * ── WHY THE DEMO HAS AN ENGINE OF ITS OWN ───────────────────────────────────
 *
 * The browser's simple store has never kept a holding (`dataService.ts`,
 * divergence B-12): no key, no reader, no writer. A signed-out browser is told
 * so and its portfolio screens are empty. That is right for a signed-out
 * browser and wrong for the demo, whose two investment accounts are a quarter
 * of the sample household's story. Step 1 of the demo wrote their gain into
 * the registers as "Market Value Change" rows and closed the Investments page
 * with a note. This is step 2 (owner, 1 Dec 2026): the three tables the
 * portfolio screens read, so those screens open on the demo as they do on an
 * account.
 *
 * ── WHAT IT IS HELD TO ──────────────────────────────────────────────────────
 *
 * `services/api/investmentService.ts`, method for method. Each rule there is a
 * decision somebody argued for (an import never overwrites a day that is
 * already priced; a typed price moves the snapshot only when it is the newest;
 * a trade's price goes with it unless another trade of that day still asserts
 * it), and a demo that behaved differently would be showing a product that
 * does not exist. Rows are kept in the database's own column names and read
 * back through the same two mappers (`toHolding`, `toInvestmentEvent`), so a
 * figure cannot be interpreted one way here and another way there.
 *
 * ── WHERE IT LIVES ──────────────────────────────────────────────────────────
 *
 * In this module's memory, for the same reason the demo's ledger lives in
 * `storageAdapter`'s map and not in the browser's stores: nothing of a demo
 * may be found by the account that signs up on this browser next. A reload
 * starts it again, and the banner says so.
 */
import {
  toInvestmentEvent,
  type InvestmentEvent,
  type InvestmentEventDraft,
  type InvestmentEventKind
} from '../services/investments/events';
import {
  toHolding,
  toHoldings,
  type InvestmentChanges,
  type InvestmentDraft,
  type InvestmentHolding,
  type QuoteWriteback
} from '../services/investments/holding';

type PriceSource = 'quote' | 'manual' | 'trade' | 'import';

/** `public.investments`, the columns the app reads. Figures are decimal strings. */
export interface DemoHoldingRow {
  id: string;
  account_id: string;
  symbol: string;
  name: string;
  quantity: string;
  cost_basis: string;
  current_price: string | null;
  currency: string;
  asset_type: string;
  purchase_date: string | null;
  purchase_price: string | null;
  last_updated: string | null;
  notes: string | null;
}

/** `public.investment_events`. */
export interface DemoEventRow {
  id: string;
  account_id: string;
  symbol: string | null;
  security_name: string;
  event_date: string;
  kind: InvestmentEventKind;
  quantity: string;
  price: string | null;
  fees: string | null;
  amount: string;
  currency: string;
  source: 'import' | 'manual';
  source_ref: string | null;
  /** A split's old units; absent on every other kind, as in the table. */
  split_from?: string | null;
  /** The rate of a trade in a foreign-priced security, as in the table. */
  fx_rate?: string | null;
}

/** `public.investment_prices`: one row per symbol per day. */
export interface DemoPriceRow {
  symbol: string;
  price_date: string;
  price: string;
  currency: string;
  source: PriceSource;
}

export interface DemoInvestmentSeed {
  holdings: readonly DemoHoldingRow[];
  events: readonly DemoEventRow[];
  prices: readonly DemoPriceRow[];
}

let holdings: DemoHoldingRow[] = [];
let events: DemoEventRow[] = [];
let prices: DemoPriceRow[] = [];

let markSeeded: () => void = () => undefined;
const seeded = new Promise<void>((resolve) => {
  markSeeded = resolve;
});

/** Replace everything held: the boot's seed, and a test's clean slate. */
export function seedDemoInvestments(seed: DemoInvestmentSeed): void {
  holdings = seed.holdings.map((row) => ({ ...row }));
  events = seed.events.map((row) => ({ ...row }));
  prices = seed.prices.map((row) => ({ ...row }));
  markSeeded();
}

/**
 * Settles once the boot has seeded this module.
 *
 * A SCREEN CAN ASK BEFORE THE SEED HAS LANDED. The Investments page and the
 * valuation behind every net-worth figure each read their holdings once, when
 * they mount, and on a page load straight to them that was before the boot
 * had finished building ten years of ledger. They were answered "none", and
 * kept it: the first preview's Portfolio tab said "No holdings recorded"
 * above a list of 41 trades per holding (1 Dec 2026). So the data layer waits
 * here before it asks this engine anything. An account's holdings wait on a
 * network; a demo's wait on this.
 */
export function demoInvestmentsSeeded(): Promise<void> {
  return seeded;
}

const newId = (): string => crypto.randomUUID();

const byDate = <T>(dateOf: (row: T) => string) => (a: T, b: T): number =>
  dateOf(a) < dateOf(b) ? -1 : dateOf(a) > dateOf(b) ? 1 : 0;

const readHolding = (row: DemoHoldingRow): InvestmentHolding => {
  const holding = toHolding({ ...row });
  if (!holding) {
    throw new Error('This holding was saved but could not be read back — reload and check.');
  }
  return holding;
};

const readEvents = (rows: readonly DemoEventRow[]): InvestmentEvent[] => {
  const read: InvestmentEvent[] = [];
  for (const row of [...rows].sort(byDate((r) => r.event_date))) {
    const event = toInvestmentEvent({ ...row });
    if (event !== null) read.push(event);
  }
  return read;
};

const priceOn = (symbol: string, date: string): DemoPriceRow | undefined =>
  prices.find((row) => row.symbol === symbol && row.price_date === date);

/** Write a day's price over whatever the day had: a quote's and a typed figure's rule. */
const replacePrice = (row: DemoPriceRow): void => {
  const held = priceOn(row.symbol, row.price_date);
  if (held) Object.assign(held, row);
  else prices.push({ ...row });
};

/** Write a day's price only where the day has none: an import's and a trade's rule. */
const fillPrice = (row: DemoPriceRow): boolean => {
  if (priceOn(row.symbol, row.price_date)) return false;
  prices.push({ ...row });
  return true;
};

/**
 * The service. Every method takes the owner first, as the cloud's does, and
 * ignores it: a demo has one ledger and nobody to tell apart.
 */
export const DemoInvestmentService = {
  async list(_owner: string): Promise<InvestmentHolding[]> {
    return toHoldings([...holdings].sort((a, b) => (a.symbol < b.symbol ? -1 : a.symbol > b.symbol ? 1 : 0)).map((row) => ({ ...row })));
  },

  async create(_owner: string, draft: InvestmentDraft): Promise<InvestmentHolding> {
    const symbol = draft.symbol.trim().toUpperCase();
    const priced = draft.currentPrice !== undefined;
    const row: DemoHoldingRow = {
      id: newId(),
      account_id: draft.accountId,
      symbol,
      name: draft.name.trim() || symbol,
      quantity: draft.quantity.toString(),
      cost_basis: draft.quantity.times(draft.averageCost).toString(),
      purchase_price: draft.averageCost.toString(),
      current_price: draft.currentPrice !== undefined ? draft.currentPrice.toString() : null,
      last_updated: priced && draft.purchaseDate ? draft.purchaseDate.toISOString() : null,
      purchase_date: draft.purchaseDate ? draft.purchaseDate.toISOString().slice(0, 10) : null,
      currency: draft.currency,
      asset_type: draft.assetType ?? 'stock',
      notes: draft.notes ?? null
    };
    holdings.push(row);
    return readHolding(row);
  },

  async update(_owner: string, id: string, changes: InvestmentChanges): Promise<InvestmentHolding> {
    const row = holdings.find((held) => held.id === id);
    if (!row) {
      throw new Error('That holding no longer exists — reload the page.');
    }
    if (changes.symbol !== undefined) row.symbol = changes.symbol.trim().toUpperCase();
    if (changes.name !== undefined) row.name = changes.name.trim();
    if (changes.currency !== undefined) row.currency = changes.currency;
    if (changes.assetType !== undefined) row.asset_type = changes.assetType;
    if (changes.notes !== undefined) row.notes = changes.notes;

    // Quantity and unit cost move the cost of the position together or not at all.
    if (changes.quantity !== undefined || changes.averageCost !== undefined) {
      const current = readHolding(row);
      const quantity = changes.quantity ?? current.quantity;
      const averageCost = changes.averageCost ?? current.averageCost;
      row.quantity = quantity.toString();
      row.cost_basis = quantity.times(averageCost).toString();
      row.purchase_price = averageCost.toString();
    }
    return readHolding(row);
  },

  async remove(_owner: string, id: string): Promise<void> {
    holdings = holdings.filter((held) => held.id !== id);
  },

  async applyQuotes(_owner: string, quotes: readonly QuoteWriteback[]): Promise<number> {
    let updated = 0;
    for (const quote of quotes) {
      const matched = holdings.filter((held) => held.symbol === quote.symbol);
      for (const row of matched) {
        row.current_price = quote.price;
        row.last_updated = quote.asOf;
      }
      updated += matched.length;
      // Only a symbol somebody holds has a history worth keeping.
      const first = matched[0];
      if (first) {
        replacePrice({
          symbol: quote.symbol,
          price_date: quote.asOf.slice(0, 10),
          price: quote.price,
          currency: first.currency.trim() !== '' ? first.currency : 'GBP',
          source: 'quote'
        });
      }
    }
    return updated;
  },

  async importPriceHistory(
    _owner: string,
    rows: readonly { symbol: string; date: string; price: string; currency: string }[],
    source: 'import' | 'trade' = 'import'
  ): Promise<number> {
    let inserted = 0;
    for (const row of rows) {
      if (fillPrice({ symbol: row.symbol, price_date: row.date, price: row.price, currency: row.currency, source })) {
        inserted += 1;
      }
    }
    return inserted;
  },

  async listPrices(
    _owner: string,
    symbol: string
  ): Promise<Array<{ date: string; price: string; source: PriceSource; currency: string }>> {
    return prices
      .filter((row) => row.symbol === symbol)
      .sort(byDate((row) => row.price_date))
      .map((row) => ({ date: row.price_date, price: row.price, source: row.source, currency: row.currency }));
  },

  async deleteEventsFor(_owner: string, accountId: string, symbol: string): Promise<void> {
    events = events.filter((row) => !(row.account_id === accountId && row.symbol === symbol));
  },

  async recordManualPrice(
    _owner: string,
    entry: { symbol: string; date: string; price: string; currency: string }
  ): Promise<void> {
    replacePrice({
      symbol: entry.symbol,
      price_date: entry.date,
      price: entry.price,
      currency: entry.currency,
      source: 'manual'
    });
    // The snapshot moves only when this is the newest day the symbol has:
    // restating an old day must not stamp an old price over today's.
    const newer = prices.some((row) => row.symbol === entry.symbol && row.price_date > entry.date);
    if (!newer) {
      for (const row of holdings) {
        if (row.symbol !== entry.symbol) continue;
        row.current_price = entry.price;
        row.last_updated = `${entry.date}T00:00:00.000Z`;
      }
    }
  },

  async importEvents(_owner: string, rows: readonly InvestmentEventDraft[]): Promise<number> {
    let inserted = 0;
    for (const row of rows) {
      // The originating program's own id: the same file twice writes nothing.
      if (events.some((held) => held.source_ref === row.sourceRef)) continue;
      events.push({
        id: newId(),
        account_id: row.accountId,
        symbol: row.symbol,
        security_name: row.securityName,
        event_date: row.date,
        kind: row.kind,
        quantity: row.quantity,
        price: row.price,
        fees: row.fees,
        amount: row.amount,
        currency: row.currency,
        source: 'import',
        source_ref: row.sourceRef
      });
      inserted += 1;
    }
    return inserted;
  },

  async listEvents(_owner: string, accountId: string): Promise<InvestmentEvent[]> {
    return readEvents(events.filter((row) => row.account_id === accountId));
  },

  async recordEvent(_owner: string, draft: Omit<InvestmentEventDraft, 'sourceRef'>): Promise<void> {
    events.push({
      id: newId(),
      account_id: draft.accountId,
      symbol: draft.symbol,
      security_name: draft.securityName,
      event_date: draft.date,
      kind: draft.kind,
      quantity: draft.quantity,
      price: draft.price,
      fees: draft.fees,
      amount: draft.amount,
      currency: draft.currency,
      source: 'manual',
      source_ref: null,
      split_from: draft.splitFrom ?? null,
      fx_rate: draft.fxRate ?? null
    });
  },

  async moveEventDate(_owner: string, eventId: string, newDate: string): Promise<{ previousDate: string }> {
    const row = events.find((held) => held.id === eventId);
    if (!row) {
      throw new Error('That trade no longer exists.');
    }
    const previousDate = row.event_date;
    row.event_date = newDate;

    // A price a trade asserted belongs on the day the trade now claims. A
    // typed figure or a quote on either day is stronger and is left alone.
    if (row.symbol !== null && previousDate !== newDate) {
      const implied = priceOn(row.symbol, previousDate);
      if (implied && implied.source === 'trade') {
        prices = prices.filter((held) => held !== implied);
        fillPrice({ ...implied, price_date: newDate });
      }
    }
    return { previousDate };
  },

  async deleteEvent(
    _owner: string,
    eventId: string
  ): Promise<{ date: string; kind: InvestmentEventKind; quantity: string; amount: string; symbol: string | null }> {
    const row = events.find((held) => held.id === eventId);
    if (!row) {
      throw new Error('That trade no longer exists.');
    }
    events = events.filter((held) => held !== row);

    // The trade's price goes with it, unless another trade of that security
    // on that day still asserts it.
    if (row.symbol !== null) {
      const symbol = row.symbol;
      const sibling = events.some((held) => held.symbol === symbol && held.event_date === row.event_date);
      if (!sibling) {
        prices = prices.filter(
          (held) => !(held.symbol === symbol && held.price_date === row.event_date && held.source === 'trade')
        );
      }
    }
    return { date: row.event_date, kind: row.kind, quantity: row.quantity, amount: row.amount, symbol: row.symbol };
  },

  async listAllEvents(_owner: string): Promise<InvestmentEvent[]> {
    return readEvents(events);
  },

  async listAllPrices(
    _owner: string
  ): Promise<Array<{ symbol: string; date: string; price: string; currency: string }>> {
    return [...prices]
      .sort(byDate((row) => row.price_date))
      .map((row) => ({ symbol: row.symbol, date: row.price_date, price: row.price, currency: row.currency }));
  }
};
