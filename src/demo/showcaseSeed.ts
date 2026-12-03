/**
 * The showcase ledger, in the shapes the browser's own store holds.
 *
 * `demo/showcaseLedger` builds the ten years; `scripts/seedShowcaseUser.mts`
 * writes them as database rows for the account the screenshots are taken of.
 * This is the second writer: the same ledger as app records, for the public
 * demo, where there is no account and no database.
 *
 * ── THE SAME LEDGER AS THE SEEDED ACCOUNT, HOLDINGS INCLUDED ────────────────
 *
 * An investment account's register carries what was paid in, AT COST, and its
 * holdings and their prices carry the gain (see the generator's note, "how an
 * investment account is valued"). The demo is written that way too: the ISA
 * and the pension get their positions, every purchase as a trade, and a price
 * a quarter, exactly as the seeder writes them to the database. They are kept
 * by `demo/demoInvestments`, in memory, because the browser's own store has
 * nowhere for a holding.
 *
 * (Step 1 of the demo, for one morning, had no holdings and wrote the gain
 * into the registers as "Market Value Change" rows instead. That is the
 * arrangement the generator's note warns against for an account that HAS
 * holdings, since it counts the gain twice, so the rows went in the same
 * change that brought the holdings.)
 *
 * Categories are the app's own starter tree (`getDefaultCategories`), ids and
 * all: a demo visitor sees exactly what a new account starts with.
 */
import { getDefaultCategories } from '../data/defaultCategories';
import type { Account, Budget, Category, Transaction } from '../types';
import type { AccountType } from '../types/accountType';
import type { DemoEventRow, DemoHoldingRow, DemoInvestmentSeed, DemoPriceRow } from './demoInvestments';
import { buildShowcaseLedger } from './showcaseLedger';
import { addDays } from '../utils/expectedItems';
import { detectRecurring } from '../utils/recurringDetection';
import { recurringAnswerKey } from '../utils/suggestionDismissals';

/** The store's records as it keeps them: JSON, so every date is its string. */
export type StoredAccount = Omit<Account, 'lastUpdated' | 'openingBalanceDate' | 'createdAt' | 'updatedAt'> & {
  lastUpdated: string; openingBalanceDate: string; createdAt: string; updatedAt: string;
};
export type StoredTransaction = Omit<Transaction, 'date'> & { date: string };
export type StoredBudget = Omit<Budget, 'createdAt' | 'updatedAt'> & { createdAt: string; updatedAt: string };

export interface ShowcaseBrowserLedger {
  accounts: StoredAccount[];
  transactions: StoredTransaction[];
  categories: Category[];
  budgets: StoredBudget[];
  /** The holdings, trades and prices: for `demo/demoInvestments`, not the store. */
  investments: DemoInvestmentSeed;
  /**
   * Expected items made by hand (owner, 2 Dec 2026), in the table's own
   * shape, as the store keeps them: what a visitor would have saved by giving
   * the add form a date after today. Never transactions. Written beside the
   * generator's ledger, not by it, so the seeder's fingerprint does not move.
   */
  expectedItems: Record<string, unknown>[];
  /**
   * The household's "yes, that is a regular payment" for every pattern still
   * running (3 Dec 2026), as the store keeps a verdict. Without them nothing
   * is confirmed, so a visitor's Forecast tab would draw the four hand-made
   * items alone and the registers would expect no salary and no bills: the
   * forecast is the thing to see, and it should not need setting up first.
   * The patterns are found by the app's own detection over this ledger, never
   * listed here, so the two cannot drift.
   */
  confirmedPatterns: { id: string; kind: 'recurring-confirmed'; subjectKey: string; subjectIds: string[]; dismissedAt: string }[];
}

/** The generator's account types are the database's words; these are the app's. */
const ACCOUNT_TYPE: Readonly<Record<string, AccountType>> = {
  checking: 'current',
  savings: 'savings',
  credit: 'credit',
  investment: 'investment',
  asset: 'asset',
  mortgage: 'mortgage',
};

/**
 * The generator speaks a few names the starter tree holds twice. The same
 * table the seeder keeps, by group then leaf.
 */
const DISAMBIGUATED: Readonly<Record<string, readonly [string, string]>> = {
  'Insurance': ['Household', 'Insurance'],
  'Insurance-V': ['Vehicles', 'Insurance'],
  'Other/Misc-H': ['Household', 'Other/Misc'],
  'Other/Misc-P': ['Personal', 'Other/Misc'],
};

/** The budgets the seeded account carries: name, category, amount, period. */
const BUDGETS: ReadonlyArray<readonly [string, string, number, 'monthly' | 'yearly']> = [
  ['Food shopping', 'Food Shopping', 1600, 'monthly'],
  ['Dining out', 'Dining Out', 900, 'monthly'],
  ['Fuel', 'Fuel Costs', 260, 'monthly'],
  ['Coffee', 'Coffee Shops', 90, 'monthly'],
  // The two yearly ones were 15,000 and 1,200, about half what this household
  // spends on each in any recent year, so both read as overspent from the
  // spring onwards (measured 1 Dec 2026: holidays 22,000 to 38,000 a year
  // since 2021, gifts 2,700 to 4,300). A budget nobody could keep is not a
  // plan. These are ones the household mostly keeps and sometimes does not.
  ['Holidays', 'Family Holidays', 30000, 'yearly'],
  ['Gifts', 'Gifts', 4000, 'yearly'],
];

export const showcaseAccountId = (key: string): string => `demo-account-${key}`;

/** Whole pence, so sums are exact and a balance agrees with its register. */
const pence = (amount: number): number => Math.round(amount * 100);

/**
 * Build the ledger for `today` (YYYY-MM-DD). Deterministic: the same day gives
 * the same ledger, ids included.
 */
export function buildShowcaseBrowserLedger(today: string): ShowcaseBrowserLedger {
  let serial = 0;
  const newId = (): string => {
    serial += 1;
    return `demo-txn-${String(serial).padStart(5, '0')}`;
  };
  const ledger = buildShowcaseLedger({ today, newId });

  // ── Categories ─────────────────────────────────────────────────────────────
  const categories: Category[] = getDefaultCategories();
  const byId = new Map(categories.map(c => [c.id, c]));
  const firstLeafByName = new Map<string, string>();
  const leafByGroupAndName = new Map<string, string>();
  for (const c of categories) {
    if (c.level !== 'detail') continue;
    if (!firstLeafByName.has(c.name)) firstLeafByName.set(c.name, c.id);
    const group = c.parentId ? byId.get(c.parentId) : undefined;
    if (group) leafByGroupAndName.set(`${group.name}:${c.name}`, c.id);
  }
  const categoryId = (ref: string | null): string => {
    // A row nobody has filed yet: the store's word for that is the empty string.
    if (ref === null) return '';
    const name = ref.replace(/^CAT:/, '');
    const pair = DISAMBIGUATED[name];
    const id = pair ? leafByGroupAndName.get(`${pair[0]}:${pair[1]}`) : firstLeafByName.get(name);
    if (!id) throw new Error(`the showcase ledger files a row under "${name}", which the starter tree does not have`);
    return id;
  };

  // ── Transactions ───────────────────────────────────────────────────────────
  const stamp = new Date(`${today}T08:00:00Z`).toISOString();
  const other = new Map<string, { id: string; account: string }>();
  for (const { out, into } of ledger.transferPairs) {
    other.set(out.id, { id: into.id, account: into.account });
    other.set(into.id, { id: out.id, account: out.account });
  }
  const transactions: StoredTransaction[] = ledger.transactions.map(t => {
    const settled = !t.uncleared;
    const pair = other.get(t.id);
    return {
      id: t.id,
      date: t.date,
      amount: t.amount,
      description: t.description,
      category: categoryId(t.category),
      accountId: showcaseAccountId(t.account),
      type: t.type,
      cleared: settled && t.date <= ledger.clearedUpTo,
      reconciled: settled && t.date <= ledger.reconciledUpTo,
      needsReview: t.needsReview ?? false,
      ...(pair ? { linkedTransferId: pair.id, transferAccountId: showcaseAccountId(pair.account) } : {}),
    };
  });

  // ── Holdings, their trades and their prices (see the header) ───────────────
  // Row for row what `scripts/seedShowcaseUser.mts` writes to the database,
  // with one difference: a quarter's price dated after `today` is left out.
  // The seeder's ledger ends on a fixed day; this one ends on the visitor's.
  const lastMonth = ledger.months - 1;
  const holdingRows: DemoHoldingRow[] = [];
  const eventRows: DemoEventRow[] = [];
  const priceRows: DemoPriceRow[] = [];
  for (const [key, holdings] of [['isa', ledger.isaHoldings], ['pension', ledger.pensionHoldings]] as const) {
    for (const h of holdings) {
      const symbol = h.inst.symbol;
      const price = ledger.priceAt(h, lastMonth);
      holdingRows.push({
        id: `demo-holding-${symbol}`,
        account_id: showcaseAccountId(key),
        symbol,
        name: h.inst.name,
        // Summed from the purchases in whole ten-thousandths and whole pence,
        // so the position is exactly its own trades and not a float's idea
        // of them.
        quantity: String(h.buys.reduce((units, b) => units + Math.round(b.qty * 10000), 0) / 10000),
        cost_basis: (h.buys.reduce((cost, b) => cost + pence(b.total), 0) / 100).toFixed(2),
        current_price: String(price),
        currency: 'GBP',
        asset_type: h.inst.assetType,
        purchase_date: h.buys[0]?.date ?? ledger.monthDate(0, 1),
        purchase_price: String(h.buys[0]?.price ?? h.inst.startPrice),
        last_updated: stamp,
        notes: null,
      });
      h.buys.forEach((b, index) => {
        eventRows.push({
          id: `demo-trade-${symbol}-${index + 1}`,
          account_id: showcaseAccountId(key),
          symbol,
          security_name: h.inst.name,
          event_date: b.date,
          kind: 'buy',
          quantity: String(b.qty),
          price: String(b.price),
          fees: '0',
          amount: String(b.total),
          currency: 'GBP',
          source: 'import',
          source_ref: `demo-trade-${symbol}-${index + 1}`,
        });
      });
      for (let quarter = 0; quarter <= lastMonth; quarter += 3) {
        const date = ledger.monthDate(quarter, 27);
        if (date >= today) continue;
        priceRows.push({ symbol, price_date: date, price: String(ledger.priceAt(h, quarter)), currency: 'GBP', source: 'manual' });
      }
      priceRows.push({ symbol, price_date: today, price: String(price), currency: 'GBP', source: 'manual' });
    }
  }

  // ── Accounts: every balance is its opening figure plus its own register ────
  const moved = new Map<string, number>();
  for (const t of transactions) moved.set(t.accountId, (moved.get(t.accountId) ?? 0) + pence(t.amount));
  const opened = ledger.monthDate(0, 1);
  const accounts: StoredAccount[] = ledger.accounts.map(a => {
    const id = showcaseAccountId(a.key);
    const type = ACCOUNT_TYPE[a.type];
    if (!type) throw new Error(`the showcase ledger has an account type the app does not: ${a.type}`);
    return {
      id,
      name: a.name,
      type,
      balance: (pence(a.initial) + (moved.get(id) ?? 0)) / 100,
      currency: 'GBP',
      institution: a.institution,
      openingBalance: a.initial,
      openingBalanceDate: opened,
      isActive: true,
      lastUpdated: stamp,
      createdAt: stamp,
      updatedAt: stamp,
      // The mortgage is held against the house: a label, never a netting.
      // The mortgage is at the rate the generator charges it interest at (3% a
      // year), so the payoff estimate beneath its register agrees with the
      // interest rows above it. Said here, beside the generator's ledger and
      // not in it, so the seeder's fingerprint does not move.
      ...(a.key === 'mortgage'
        ? { securedAgainstAccountIds: [showcaseAccountId('house')], interestRate: 3 }
        : {}),
    };
  });

  // ── Budgets ────────────────────────────────────────────────────────────────
  const budgets: StoredBudget[] = BUDGETS.map(([name, categoryName, amount, period], index) => ({
    id: `demo-budget-${index + 1}`,
    name,
    categoryId: categoryId(categoryName),
    amount,
    period,
    startDate: `${today.slice(0, 4)}-01-01`,
    isActive: true,
    alertThreshold: 80,
    spent: 0,
    createdAt: stamp,
    updatedAt: stamp,
  }));

  // ── What the household expects, made by hand ───────────────────────────────
  // Dated from `today`, so they sit where they do whatever day the visitor
  // arrives: a one-off, a monthly payment, and a monthly transfer that shows
  // in both registers, all ahead; and one two days ago and not yet seen, so a
  // visitor can try "Enter it now" on it. Invented figures, like everything
  // here.
  const expectedRow = (
    id: string,
    description: string,
    amountMinor: number,
    firstDate: string,
    repeats: string,
    counterpart: string | null
  ): Record<string, unknown> => ({
    id,
    account_id: showcaseAccountId('current'),
    counterpart_account_id: counterpart === null ? null : showcaseAccountId(counterpart),
    description,
    amount_minor: amountMinor,
    direction: 'out',
    category_id: null,
    first_date: firstDate,
    repeats,
    ends_on: null,
    created_at: stamp,
    updated_at: stamp,
  });
  const expectedItems = [
    expectedRow('demo-expected-1', 'Window cleaner', 2000, addDays(today, 6), 'monthly', null),
    expectedRow('demo-expected-2', 'Car service', 24000, addDays(today, 19), 'none', null),
    expectedRow('demo-expected-3', 'Top up the saver', 50000, addDays(today, 12), 'monthly', 'saver'),
    expectedRow('demo-expected-4', 'Gardener', 3500, addDays(today, -2), 'none', null),
  ];

  // ── What the household has confirmed as regular ────────────────────────────
  // Every pattern the app finds that has not stopped: the salary, the bills,
  // the standing orders and the card payments. A stopped one is left alone,
  // as a person who had cancelled it would leave it.
  const [year, month, day] = today.split('-').map(Number);
  const confirmedPatterns = detectRecurring(transactions, new Date(year, month - 1, day))
    .filter(detection => !detection.stopped)
    .map((detection, index) => ({
      id: `demo-confirmed-${index + 1}`,
      kind: 'recurring-confirmed' as const,
      subjectKey: recurringAnswerKey(detection.accountId, detection.direction, detection.payeeKey),
      subjectIds: [],
      dismissedAt: stamp,
    }));

  return {
    accounts,
    transactions,
    categories,
    budgets,
    investments: { holdings: holdingRows, events: eventRows, prices: priceRows },
    expectedItems,
    confirmedPatterns,
  };
}
