/**
 * The demo's ledger, held to the things a stranger would catch.
 *
 * A demo is read by people deciding whether to trust the app with their own
 * money, so the sample has to be a ledger that adds up: a balance that
 * disagrees with its register, a transfer with one leg, or a row filed under
 * a category that is not there is exactly what the product says it prevents.
 */
import { describe, expect, it } from 'vitest';
import { toInvestmentEvent } from '../services/investments/events';
import { toHoldings } from '../services/investments/holding';
import { buildInvestmentValuation } from '../services/investments/investmentValuation';
import { toDecimal } from '../utils/decimal';
import { buildShowcaseLedger } from './showcaseLedger';
import { buildShowcaseBrowserLedger, showcaseAccountId } from './showcaseSeed';
import { expectedItemFromRow } from '../services/expectedPlans/rows';
import { addDays, selectExpectedItems } from '../utils/expectedItems';
import { canEnterNow } from '../utils/expectedEntry';
import { compareText } from '../utils/localeFormat';
import { detectRecurring } from '../utils/recurringDetection';
import { recurringAnswerKey } from '../utils/suggestionDismissals';
import { estimateLoanPayoff } from '../utils/loanPayoffEstimate';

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

  it('sets yearly budgets the household could keep', () => {
    // They were about half a year's spending and read as overspent by spring.
    for (const budget of ledger.budgets.filter(b => b.period === 'yearly')) {
      const spent = -ledger.transactions
        .filter(t => t.category === budget.categoryId && t.date.startsWith('2026'))
        .reduce((sum, t) => sum + t.amount, 0);
      expect(spent).toBeGreaterThan(budget.amount * 0.5);
      expect([budget.name, spent < budget.amount]).toEqual([budget.name, true]);
    }
  });

  it('never leaves the current account overdrawn at the end of a day', () => {
    // Salary was dated after the month's bills, and the account read five
    // figures below zero for most of every month.
    const current = account('current');
    const byDay = new Map<string, number>();
    for (const t of ledger.transactions) {
      if (t.accountId === current.id) byDay.set(t.date, (byDay.get(t.date) ?? 0) + pence(t.amount));
    }
    let balance = pence(current.openingBalance ?? 0);
    const overdrawn: string[] = [];
    for (const day of [...byDay.keys()].sort()) {
      balance += byDay.get(day) ?? 0;
      if (balance < 0) overdrawn.push(day);
    }
    expect(overdrawn).toEqual([]);
    expect(balance).toBe(pence(current.balance));
  });

  it('builds on the days a quarter’s purchase has not happened yet', () => {
    // The first nine days of January, April, July and October. It refused to
    // build on them, which for a demo is an empty app on forty days a year.
    for (const day of ['2027-01-01', '2027-01-09', '2027-04-03', '2027-07-05', '2027-10-08', '2028-01-02']) {
      const early = buildShowcaseBrowserLedger(day);
      const { holdings, events, prices } = early.investments;
      expect([day, holdings.length]).toEqual([day, 11]);
      expect(events.filter(e => e.event_date > day)).toEqual([]);
      expect(prices.filter(p => p.price_date > day)).toEqual([]);
      expect(early.transactions.filter(t => t.date > day)).toEqual([]);
      for (const h of holdings) {
        const units = events.filter(e => e.symbol === h.symbol).reduce((sum, e) => sum.plus(e.quantity), toDecimal(0));
        expect([day, h.symbol, h.quantity]).toEqual([day, h.symbol, units.toString()]);
      }
    }
  });

  it('holds the mortgage against the house', () => {
    expect(account('mortgage').securedAgainstAccountIds).toEqual([showcaseAccountId('house')]);
  });
});

describe('the investment accounts: registers at cost, the gain in the holdings', () => {
  // The arrangement the database has (see the generator's note, "how an
  // investment account is valued"), and the one the app's valuation reads:
  // what a surface shows is the register's balance plus what the holdings
  // have gained. These checks are that the two halves tell one story.
  const source = buildShowcaseLedger({ today: TODAY, newId: () => 'unused' });
  const last = source.months - 1;
  const { holdings, events, prices } = ledger.investments;
  const valuation = buildInvestmentValuation(
    events.map(row => {
      const event = toInvestmentEvent({ ...row });
      if (!event) throw new Error(`an unreadable trade: ${row.id}`);
      return event;
    }),
    toHoldings(holdings.map(row => ({ ...row }))),
    prices.map(row => ({ symbol: row.symbol, date: row.price_date, price: row.price, currency: row.currency })),
  );

  it('writes no market value rows into an account that has holdings', () => {
    // The pension's tax relief is filed under "Account Adjustment", which is
    // money in at cost. What must not be here is the GAIN, written twice.
    const invested = new Set([showcaseAccountId('isa'), showcaseAccountId('pension')]);
    const rows = ledger.transactions.filter(t => invested.has(t.accountId) && t.category === 'revaluation-market');
    expect(rows).toEqual([]);
    // The house has no holdings, so its register is where its value lives.
    expect(ledger.transactions.some(
      t => t.accountId === showcaseAccountId('house') && t.category === 'revaluation-market',
    )).toBe(true);
  });

  it('has eleven positions, each exactly the sum of its own purchases', () => {
    expect(holdings).toHaveLength(11);
    for (const h of holdings) {
      const buys = events.filter(e => e.symbol === h.symbol);
      expect(buys.length).toBeGreaterThan(0);
      expect(buys.every(e => e.kind === 'buy' && e.account_id === h.account_id)).toBe(true);
      const units = buys.reduce((sum, e) => sum.plus(e.quantity), toDecimal(0));
      const cost = buys.reduce((sum, e) => sum.plus(e.amount), toDecimal(0));
      expect([h.symbol, h.quantity]).toEqual([h.symbol, units.toString()]);
      expect([h.symbol, h.cost_basis]).toEqual([h.symbol, cost.toFixed(2)]);
    }
  });

  it('prices every position on the day the ledger ends, and on no day after it', () => {
    for (const h of holdings) {
      const series = prices.filter(row => row.symbol === h.symbol);
      expect(series.filter(row => row.price_date > TODAY)).toEqual([]);
      expect(series.find(row => row.price_date === TODAY)?.price).toBe(h.current_price);
      expect(new Set(series.map(row => row.price_date)).size).toBe(series.length);
      expect(series.length).toBeGreaterThan(30);
    }
    expect(valuation.unpricedPositions).toBe(0);
    expect(valuation.currencyMismatches).toBe(0);
  });

  for (const [key, positions] of [['isa', source.isaHoldings], ['pension', source.pensionHoldings]] as const) {
    it(`keeps the ${key}'s register at what was paid in`, () => {
      const atCost = pence(source.accounts.find(a => a.key === key)?.initial ?? 0)
        + source.transactions.filter(t => t.account === key).reduce((sum, t) => sum + pence(t.amount), 0);
      expect(pence(account(key).balance)).toBe(atCost);
    });

    it(`values the ${key} at what its holdings are worth today`, () => {
      const mine = holdings.filter(h => h.account_id === showcaseAccountId(key));
      expect(mine.map(h => h.symbol)).toEqual(positions.map(h => h.inst.symbol));
      const gain = mine.reduce(
        (sum, h) => sum.plus(toDecimal(h.quantity).times(h.current_price ?? '0')).minus(h.cost_basis),
        toDecimal(0),
      );
      expect(gain.greaterThan(0)).toBe(true);
      // To the penny: the valuation pools cost and prices in decimals, as this does.
      expect(valuation.deltaAt(showcaseAccountId(key), TODAY).toFixed(2)).toBe(gain.toFixed(2));
      // And the generator's own arithmetic agrees, within the floats it works in.
      const worth = positions.reduce((sum, h) => sum + h.qty * source.priceAt(h, last), 0);
      const paid = positions.reduce((sum, h) => sum + h.cost, 0);
      expect(Math.abs(gain.toNumber() - (worth - paid))).toBeLessThan(0.05);
    });

    it(`values the ${key} at nothing before its first purchase, and less in its early years`, () => {
      const id = showcaseAccountId(key);
      expect(valuation.deltaAt(id, '2000-01-01').toNumber()).toBe(0);
      const early = valuation.deltaAt(id, source.monthDate(12, 28)).toNumber();
      expect(early).toBeLessThan(valuation.deltaAt(id, TODAY).toNumber());
    });
  }

  it('lands the whole ledger where the story says it does', () => {
    const balances = ledger.accounts.reduce((sum, a) => sum + pence(a.balance), 0) / 100;
    const gain = valuation.deltaAt(showcaseAccountId('isa'), TODAY)
      .plus(valuation.deltaAt(showcaseAccountId('pension'), TODAY))
      .toNumber();
    expect(balances + gain).toBeGreaterThan(1_700_000);
    expect(balances + gain).toBeLessThan(1_850_000);
  });
});

describe('what the demo household expects (owner, 2 Dec 2026)', () => {
  const handMade = ledger.expectedItems.flatMap(row => {
    const item = expectedItemFromRow(row);
    return item ? [item] : [];
  });

  it('holds items made by hand, one of them due already, and none of them a transaction', () => {
    expect(handMade).toHaveLength(ledger.expectedItems.length);
    expect(handMade.filter(item => item.firstDate <= TODAY).map(item => [item.description, item.firstDate])).toEqual([
      ['Gardener', addDays(TODAY, -2)],
    ]);
    const transactionIds = new Set(ledger.transactions.map(t => t.id));
    expect(handMade.some(item => transactionIds.has(item.id))).toBe(false);
  });

  it('shows them in the current account and the saver through the one selector', () => {
    const transactions = ledger.transactions.map(t => ({ ...t, date: new Date(`${t.date}T00:00:00`) }));
    const select = (accountId: string) => selectExpectedItems({
      transactions, confirmedKeys: new Set(), today: TODAY, until: addDays(TODAY, 30), accountId, handMade,
      compareLabels: compareText,
    });
    expect(select(showcaseAccountId('current')).expected.map(item => item.label)).toEqual([
      'Gardener', 'Window cleaner', 'Top up the saver', 'Car service',
    ]);
    expect(select(showcaseAccountId('saver')).expected.map(item => [item.label, item.amount])).toEqual([
      ['Top up the saver', 500],
    ]);
  });

  it('offers a visitor one to enter now, on every day the demo can be built', () => {
    // A quarter's first days, the turn of a year and a leap day: whatever the
    // ledger holds near the day, the late one is still unmet and can be entered.
    for (const day of ['2027-01-01', '2027-01-09', '2027-03-31', '2027-04-02', '2028-02-29', '2028-12-31']) {
      const built = buildShowcaseBrowserLedger(day);
      const items = built.expectedItems.flatMap(row => {
        const item = expectedItemFromRow(row);
        return item ? [item] : [];
      });
      const rows = built.transactions.map(t => ({ ...t, date: new Date(`${t.date}T00:00:00`) }));
      const answer = selectExpectedItems({
        transactions: rows, confirmedKeys: new Set(), today: day, until: addDays(day, 30),
        accountId: showcaseAccountId('current'), handMade: items,
        compareLabels: compareText,
      });
      const gardener = answer.expected.find(item => item.label === 'Gardener');
      expect(gardener && canEnterNow(gardener, day), day).toBe(true);
    }
  });

  it('has confirmed its regular payments, so a visitor finds a forecast already there', () => {
    // On every day the demo can be built: the salary, bills and transfers are
    // expected on the current account in the next month (thirty-one days: on
    // the 1st the salary is already in, and the next is the 1st to come), and nothing
    // confirmed is so long overdue that the lists open on a pile of misses.
    for (const day of [TODAY, '2027-01-01', '2027-01-09', '2027-03-31', '2028-02-29', '2028-12-31']) {
      const built = buildShowcaseBrowserLedger(day);
      expect(built.confirmedPatterns.length, day).toBeGreaterThan(10);
      expect(new Set(built.confirmedPatterns.map(verdict => verdict.subjectKey)).size, day).toBe(built.confirmedPatterns.length);
      expect(built.confirmedPatterns.every(verdict => verdict.kind === 'recurring-confirmed'), day).toBe(true);

      const rows = built.transactions.map(t => ({ ...t, date: new Date(`${t.date}T00:00:00`) }));
      const answer = selectExpectedItems({
        transactions: rows,
        confirmedKeys: new Set(built.confirmedPatterns.map(verdict => verdict.subjectKey)),
        today: day, until: addDays(day, 31), accountId: showcaseAccountId('current'),
        compareLabels: compareText,
      });
      const kinds = new Set(answer.expected.map(item => `${item.kind}:${item.direction}`));
      expect(kinds, day).toEqual(new Set(['payment:in', 'payment:out', 'transfer:out']));
      expect(answer.dropped, day).toEqual([]);
    }
  });
});

describe('the demo mortgage has a rate, so its payoff can be estimated (3 Dec 2026)', () => {
  it('holds the rate the generator charges interest at, and estimates a payoff that agrees with the ledger', () => {
    const built = buildShowcaseBrowserLedger(TODAY);
    const mortgage = built.accounts.find(account => account.id === showcaseAccountId('mortgage'));
    expect(mortgage?.interestRate).toBe(3);
    if (!mortgage) return;

    // With its monthly payment confirmed, as a household would have it.
    const rows = built.transactions.map(t => ({ ...t, date: new Date(`${t.date}T00:00:00`) }));
    const paidIn = detectRecurring(rows, new Date(`${TODAY}T00:00:00`))
      .filter(detection => detection.accountId === mortgage.id && detection.direction === 'in');
    expect(paidIn).toHaveLength(1);
    const estimate = estimateLoanPayoff({
      account: mortgage,
      transactions: rows,
      confirmedKeys: new Set(paidIn.map(d => recurringAnswerKey(d.accountId, d.direction, d.payeeKey))),
      handMade: [],
      says: [],
      today: TODAY,
      compareLabels: compareText,
    });
    expect(estimate?.payoff.status).toBe('paid-off');
    if (estimate?.payoff.status !== 'paid-off') return;

    // The ledger's own last interest charge is a month of 3% on what was owed;
    // the estimate's first month must be the same order of figure, so its
    // total cannot be less than one such month nor more than every remaining
    // month charged at today's balance.
    const lastCharge = Math.abs(
      built.transactions.filter(t => t.accountId === mortgage.id && t.description === 'INTEREST CHARGED').at(-1)?.amount ?? 0
    );
    expect(lastCharge).toBeGreaterThan(0);
    expect(estimate.payoff.interest).toBeGreaterThan(lastCharge);
    expect(estimate.payoff.interest).toBeLessThan(lastCharge * estimate.payoff.paymentCount);
  });
});
