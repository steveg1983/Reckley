/**
 * The demo's ledger, held to the things a stranger would catch.
 *
 * A demo is read by people deciding whether to trust the app with their own
 * money, so the sample has to be a ledger that adds up: a balance that
 * disagrees with its register, a transfer with one leg, or a row filed under
 * a category that is not there is exactly what the product says it prevents.
 */
import { describe, expect, it } from 'vitest';
import { buildShowcaseLedger } from './showcaseLedger';
import { buildShowcaseBrowserLedger, showcaseAccountId } from './showcaseSeed';

const TODAY = '2026-12-01';
const ledger = buildShowcaseBrowserLedger(TODAY);
const pence = (amount: number): number => Math.round(amount * 100);
const account = (key: string): (typeof ledger.accounts)[number] => {
  const found = ledger.accounts.find(a => a.id === showcaseAccountId(key));
  if (!found) throw new Error(`no ${key} account`);
  return found;
};

describe('the showcase ledger in the browser’s shapes', () => {
  it('is the same ledger every time it is built for the same day', () => {
    expect(buildShowcaseBrowserLedger(TODAY)).toEqual(ledger);
  });

  it('has the eight accounts, typed in the app’s words', () => {
    expect(ledger.accounts.map(a => [a.name, a.type])).toEqual([
      ['Premier Current Account', 'current'],
      ['Instant Access Saver', 'savings'],
      ['Platinum Cashback Card', 'credit'],
      ['Rewards Visa', 'credit'],
      ['Personal Pension — SIPP', 'investment'],
      ['Stocks & Shares ISA', 'investment'],
      ['Home — 14 Orchard Lane', 'asset'],
      ['Mortgage — 14 Orchard Lane', 'mortgage'],
    ]);
    expect(ledger.accounts.every(a => a.currency === 'GBP' && a.isActive === true)).toBe(true);
  });

  it('gives every account the balance its own register adds up to, to the penny', () => {
    for (const a of ledger.accounts) {
      const moved = ledger.transactions
        .filter(t => t.accountId === a.id)
        .reduce((sum, t) => sum + pence(t.amount), 0);
      expect([a.name, pence(a.balance)]).toEqual([a.name, pence(a.openingBalance ?? 0) + moved]);
    }
  });

  it('files every row under a category the starter tree has, or under none', () => {
    const known = new Set(ledger.categories.map(c => c.id));
    const strays = ledger.transactions.filter(t => t.category !== '' && !known.has(t.category));
    expect(strays).toEqual([]);
    // The handful left unfiled on purpose are the To Review work.
    const unfiled = ledger.transactions.filter(t => t.category === '');
    expect(unfiled.length).toBeGreaterThan(0);
    expect(unfiled.every(t => t.needsReview === true)).toBe(true);
  });

  it('gives every transfer two legs that point at each other and cancel', () => {
    const byId = new Map(ledger.transactions.map(t => [t.id, t]));
    const legs = ledger.transactions.filter(t => t.type === 'transfer');
    expect(legs.length).toBeGreaterThan(1000);
    for (const leg of legs) {
      const other = leg.linkedTransferId ? byId.get(leg.linkedTransferId) : undefined;
      expect(other?.linkedTransferId).toBe(leg.id);
      expect(other?.accountId).toBe(leg.transferAccountId);
      expect(pence(other?.amount ?? Number.NaN) + pence(leg.amount)).toBe(0);
    }
  });

  it('dates nothing after the day it was built for', () => {
    expect(ledger.transactions.filter(t => t.date > TODAY)).toEqual([]);
    expect(ledger.transactions.some(t => t.date.startsWith(TODAY.slice(0, 7)) || t.date.startsWith('2026-11'))).toBe(true);
  });

  it('holds every amount as a finite number of whole pence', () => {
    for (const t of ledger.transactions) {
      expect(Number.isFinite(t.amount)).toBe(true);
      expect(Math.abs(t.amount * 100 - pence(t.amount))).toBeLessThan(1e-6);
    }
  });

  it('points each budget at a category that exists', () => {
    const known = new Set(ledger.categories.map(c => c.id));
    expect(ledger.budgets).toHaveLength(6);
    expect(ledger.budgets.every(b => known.has(b.categoryId))).toBe(true);
  });

  it('holds the mortgage against the house', () => {
    expect(account('mortgage').securedAgainstAccountIds).toEqual([showcaseAccountId('house')]);
  });
});

describe('the investment accounts, in a store that keeps no holdings', () => {
  // The database keeps these registers at cost and the gain in the holdings.
  // The browser has no holdings, so the gain is written as revaluation rows:
  // without them the ISA would show what was paid in and none of what it grew
  // to. This is the check that the two tell one story.
  const source = buildShowcaseLedger({ today: TODAY, newId: () => 'unused' });
  const last = source.months - 1;

  for (const [key, holdings] of [['isa', source.isaHoldings], ['pension', source.pensionHoldings]] as const) {
    it(`shows the ${key} at what its holdings are worth, not at what was paid in`, () => {
      const worth = holdings.reduce((sum, h) => sum + pence(h.qty * source.priceAt(h, last)), 0);
      const paid = holdings.reduce((sum, h) => sum + h.buys.reduce((s, b) => s + pence(b.total), 0), 0);
      const atCost = pence(source.accounts.find(a => a.key === key)?.initial ?? 0)
        + source.transactions.filter(t => t.account === key).reduce((sum, t) => sum + pence(t.amount), 0);

      expect(worth).toBeGreaterThan(paid);
      expect(pence(account(key).balance)).toBe(atCost + (worth - paid));
    });

    it(`files the ${key}'s gain as revaluation, which is neither income nor spending`, () => {
      const rows = ledger.transactions.filter(
        t => t.accountId === showcaseAccountId(key) && t.category === 'revaluation-market',
      );
      expect(rows.length).toBeGreaterThan(30);
      const revaluation = ledger.categories.find(c => c.id === 'revaluation-market');
      expect(revaluation?.isRevaluationCategory).toBe(true);
    });
  }

  it('lands the whole ledger where the story says it does', () => {
    const netWorth = ledger.accounts.reduce((sum, a) => sum + pence(a.balance), 0) / 100;
    expect(netWorth).toBeGreaterThan(1_700_000);
    expect(netWorth).toBeLessThan(1_850_000);
  });
});
