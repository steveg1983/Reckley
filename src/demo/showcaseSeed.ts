/**
 * The showcase ledger, in the shapes the browser's own store holds.
 *
 * `demo/showcaseLedger` builds the ten years; `scripts/seedShowcaseUser.mts`
 * writes them as database rows for the account the screenshots are taken of.
 * This is the second writer: the same ledger as app records, for the public
 * demo, where there is no account and no database.
 *
 * ── WHAT IS DIFFERENT FROM THE SEEDED ACCOUNT, AND WHY ──────────────────────
 *
 * One thing, and it is about what a browser can hold rather than about the
 * ledger. The database keeps an investment account's register AT COST and its
 * gain in the holdings (see the generator's note, "how an investment account
 * is valued"). The browser's store keeps no holdings, so an ISA written that
 * way would show what was paid in and nothing of what it grew to: about a
 * quarter of a million pounds of the story missing from net worth.
 *
 * So here, and only here, the gain is written into the register as "Market
 * Value Change" rows, one a quarter. That is the arrangement the generator's
 * note warns against for an account that HAS holdings (it counts the gain
 * twice) and prescribes for one that has none (the house). In the browser the
 * ISA and the pension have none. When the browser store learns to hold
 * holdings, these rows go and the holdings arrive in the same change.
 *
 * Categories are the app's own starter tree (`getDefaultCategories`), ids and
 * all: a demo visitor sees exactly what a new account starts with.
 */
import { getDefaultCategories } from '../data/defaultCategories';
import type { Account, Budget, Category, Transaction } from '../types';
import type { AccountType } from '../types/accountType';
import { buildShowcaseLedger } from './showcaseLedger';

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
  ['Holidays', 'Family Holidays', 15000, 'yearly'],
  ['Gifts', 'Gifts', 1200, 'yearly'],
];

const MARKET_VALUE_CHANGE = 'revaluation-market';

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

  // ── What the holdings grew by, as register rows (see the header) ───────────
  const lastMonth = ledger.months - 1;
  for (const [key, holdings] of [['isa', ledger.isaHoldings], ['pension', ledger.pensionHoldings]] as const) {
    let carried = 0;
    for (let month = 2; month <= lastMonth + 2; month += 3) {
      const at = Math.min(month, lastMonth);
      const nominal = ledger.monthDate(at, 27);
      const date = nominal > today ? today : nominal;
      let gain = 0;
      for (const h of holdings) {
        let quantity = 0;
        let cost = 0;
        for (const b of h.buys) {
          if (b.date > date) continue;
          quantity += b.qty;
          cost += pence(b.total);
        }
        gain += pence(quantity * ledger.priceAt(h, at)) - cost;
      }
      const change = gain - carried;
      carried = gain;
      if (change !== 0) {
        transactions.push({
          id: newId(),
          date,
          amount: change / 100,
          description: 'Market value change',
          category: MARKET_VALUE_CHANGE,
          accountId: showcaseAccountId(key),
          type: change >= 0 ? 'income' : 'expense',
          cleared: date <= ledger.clearedUpTo,
          reconciled: date <= ledger.reconciledUpTo,
          needsReview: false,
        });
      }
      if (at === lastMonth) break;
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
      ...(a.key === 'mortgage' ? { securedAgainstAccountIds: [showcaseAccountId('house')] } : {}),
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

  return { accounts, transactions, categories, budgets };
}
