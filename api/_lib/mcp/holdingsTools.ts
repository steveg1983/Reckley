/**
 * INVESTMENTS, for Claude: what is held and what it is worth, and the trades
 * behind it (1 Jan 2027).
 *
 * The same code as the screens: `buildHoldingsAsAt` is the Holdings report,
 * `buildInvestmentValuation` what every portfolio total adds to its ledger
 * balance, and `buildSecurityRegister` the gain on each sale. Nothing is
 * worked out a second way here.
 *
 * Every total, share and percentage a question is likely to want is given,
 * because a model must never add figures up (CLAUDE.md, 1 Jan 2027). A figure
 * with no exchange rate is never added in as it stands: the total is withheld
 * and the currency named.
 */

import type { McpServer } from '@modelcontextprotocol/server';
import * as z from 'zod/v4';
import type { InvestmentEvent } from '../../../src/services/investments/events.js';
import { nameWithSymbol } from '../../../src/services/investments/holdingLabel.js';
import { buildHoldingsAsAt, type HeldPosition } from '../../../src/services/investments/holdingsAsAt.js';
import { buildInvestmentValuation, type SymbolPricePoint } from '../../../src/services/investments/investmentValuation.js';
import { hasLivePrice, outOfDateDays } from '../../../src/services/investments/livePrice.js';
import { ratesNeeded } from '../../../src/services/investments/priceConversion.js';
import { buildSecurityRegister } from '../../../src/services/investments/securityRegister.js';
import { DEVICE_TIME_ZONE_KEY } from '../../../src/services/push/prefs.js';
import { buildTopLevelIdByAccountId } from '../../../src/utils/accountNesting.js';
import { compareDays } from '../../../src/utils/dayKey.js';
import { toDecimal, type DecimalInstance } from '../../../src/utils/decimal.js';
import { isoDayIn } from '../../../src/utils/futureDate.js';
import { sumInOneCurrency } from '../../../src/utils/sumInOneCurrency.js';
import { DISPLAY_CURRENCY_KEY } from '../budget-status.js';
import { dayRatesFor, type LoadRates } from '../flow-rates.js';
import type { InvestmentLedger } from '../investment-ledger.js';
import { usableTimeZone } from '../widget-budgets.js';
import type { PortAccount, ReckleyPort } from './port.js';
import { answered, byCodePoint, fitPage, money, READ_ONLY, refuse, responseFormat, withoutText, type Answer } from './toolText.js';

export const HOLDINGS_TOOL_NAMES = ['reckley_investment_holdings', 'reckley_investment_trades'] as const;

const NOT_READ_WHOLE = 'The investments could not be read in full, so nothing is given: part of them would be a wrong figure.';

const ZERO = toDecimal(0);

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD');
const accountArg = z.string().min(1).optional().describe('Only the portfolio this account belongs to (from reckley_list_accounts)');
const holdingArg = z.string().trim().min(1).optional().describe('Only holdings whose name or code contains this');

const localDate = (isoDay: string): Date => {
  const [y, m, d] = isoDay.split('-').map(Number);
  return new Date(y, m - 1, d);
};

interface Ready {
  today: string;
  display: string;
  accounts: Map<string, PortAccount>;
  /** The portfolio each account belongs to: itself, or the one it sits inside. */
  portfolioOf: ReadonlyMap<string, string>;
  /** Only this portfolio, when one was asked about. */
  only: string | null;
  ledger: InvestmentLedger;
}

/** Everything the two read, or the sentence that says why not. */
async function read(port: ReckleyPort, now: () => Date, accountId: string | undefined): Promise<Ready | Answer> {
  const [accounts, preferences, ledger] = await Promise.all([
    port.listAccounts(), port.preferenceValues?.() ?? {}, port.investmentLedger(),
  ]);
  const values: Record<string, string> = preferences;
  const portfolioOf = buildTopLevelIdByAccountId(accounts);
  if (accountId !== undefined && !portfolioOf.has(accountId)) {
    return refuse(`No account has id ${accountId}. Find ids with reckley_list_accounts.`);
  }
  if (ledger === null) return refuse(NOT_READ_WHOLE);
  return {
    today: isoDayIn(usableTimeZone(values[DEVICE_TIME_ZONE_KEY]), now()),
    display: values[DISPLAY_CURRENCY_KEY] || 'GBP',
    accounts: new Map(accounts.map(account => [account.id, account])),
    portfolioOf,
    only: accountId === undefined ? null : portfolioOf.get(accountId) ?? null,
    ledger,
  };
}

const matches = (text: string | undefined, name: string, symbol: string | null): boolean => {
  if (text === undefined) return true;
  const wanted = text.toLowerCase();
  return name.toLowerCase().includes(wanted) || (symbol ?? '').toLowerCase().includes(wanted);
};

/**
 * Each share's newest price on or before the day, one per currency: all that
 * values a day, and it keeps the rates asked for to a few days, not years.
 */
const newestPrices = (prices: readonly SymbolPricePoint[], until: string): SymbolPricePoint[] => {
  const newest = new Map<string, SymbolPricePoint>();
  for (const point of prices) {
    if (point.date > until) continue;
    const key = `${point.symbol}|${point.currency}`;
    const known = newest.get(key);
    if (known === undefined || point.date >= known.date) newest.set(key, point);
  }
  return [...newest.values()];
};

/** "12.5%" of a whole, or null where there is no whole to be a part of. */
const percent = (part: DecimalInstance, whole: DecimalInstance): string | null =>
  whole.isZero() ? null : `${part.dividedBy(whole).times(100).toFixed(1)}%`;

/** A price for ONE unit, which two decimal places would round away. */
const unitPrice = (price: DecimalInstance, currency: string): string => `${price.toDecimalPlaces(6).toString()} ${currency}`;

type Money = Array<{ currency: string; amount: DecimalInstance }>;
type RateOf = (currency: string) => DecimalInstance | null;

/** Value, cost and gain of some positions in one currency; `missing` names what could not be added. */
function addUp(positions: readonly HeldPosition[], rateOf: RateOf) {
  const pick = (of: (position: HeldPosition) => DecimalInstance | null): Money =>
    positions.flatMap(position => {
      const amount = of(position);
      return amount === null ? [] : [{ currency: position.currency, amount }];
    });
  const value = sumInOneCurrency(pick(position => position.value), rateOf);
  // The cost a gain is a percentage OF: a holding with no price has no gain,
  // and counting what it cost would shrink everybody else's.
  const pricedCost = sumInOneCurrency(pick(position => (position.value === null ? null : position.cost)), rateOf);
  const unpricedCost = sumInOneCurrency(pick(position => (position.value === null ? position.cost : null)), rateOf);
  const gain = sumInOneCurrency(pick(position => position.gain), rateOf);
  return {
    value: value.total, pricedCost: pricedCost.total, unpricedCost: unpricedCost.total, gain: gain.total,
    missing: [...new Set([...value.missing, ...unpricedCost.missing])],
  };
}

const noRate = (missing: readonly string[]): string =>
  `No total: there is no exchange rate for ${[...missing].sort(byCodePoint).join(', ')}.`;

/** A set of positions in words: the total, or why there is none. */
function totalOf(positions: readonly HeldPosition[], currency: string, rateOf: RateOf) {
  const sums = addUp(positions, rateOf);
  if (sums.missing.length > 0) return { no_total: noRate(sums.missing) };
  return {
    value: money(sums.value.toNumber(), currency),
    cost: money(sums.pricedCost.toNumber(), currency),
    gain: money(sums.gain.toNumber(), currency),
    gain_percent: percent(sums.gain, sums.pricedCost),
    ...(sums.unpricedCost.isZero() ? {} : { cost_of_holdings_with_no_price: money(sums.unpricedCost.toNumber(), currency) }),
  };
}

const totalLine = (total: ReturnType<typeof totalOf>): string =>
  'no_total' in total
    ? total.no_total ?? ''
    : `worth ${total.value} · cost ${total.cost} · gain ${total.gain}${total.gain_percent === null ? '' : ` (${total.gain_percent})`}` +
      `${total.cost_of_holdings_with_no_price ? ` · and ${total.cost_of_holdings_with_no_price} paid for holdings with no price` : ''}`;

const GAINS_ARE =
  'A gain is what a holding is worth less what the units still held cost. It leaves out dividends and anything already sold.';

const TRADE_WORDS: Record<InvestmentEvent['kind'], string> = {
  buy: 'bought',
  reinvest: 'dividend taken as new shares',
  sell: 'sold',
  write_off: 'written off',
  split: 'share split',
};

export function registerHoldingsTools(server: McpServer, port: ReckleyPort, now: () => Date, loadRates?: LoadRates): void {
  server.registerTool(
    'reckley_investment_holdings',
    {
      title: 'Investment holdings',
      description: `What the person holds in their investment accounts, today or at the end of a past day, valued at the last recorded price: the app's Holdings report. For each holding: units, price and its date, what the units still held cost, what they are worth, the gain or loss, and its share of everything held. Also totals, each portfolio's worth with its cash, and one line for a holding kept in more than one portfolio. Use it for "what are my investments worth", "which holding has done best", "how much do I have in X".

Quote these totals, shares and percentages; never work one out. Largest first. Prices are the last recorded, not live. A gain leaves out dividends and past sales: for sales use reckley_investment_trades, and for income from dividends reckley_spending_by_category, which lists income by category.

The other tools count investment accounts at cost, so reckley_net_worth and reckley_list_accounts can differ from the worth given here, which is what the app's own screens show. Do not recommend buying or selling.`,
      inputSchema: z.strictObject({
        as_of: day.optional().describe('A past day, YYYY-MM-DD. Leave out for today'),
        account_id: accountArg,
        holding: holdingArg,
        response_format: responseFormat,
      }),
      annotations: READ_ONLY,
    },
    async ({ as_of, account_id, holding, response_format }) => {
      const ready = await read(port, now, account_id);
      if ('content' in ready) return ready;
      const { today, display, accounts, portfolioOf, only, ledger } = ready;
      const asAt = as_of ?? today;
      if (asAt > today) return refuse(`${asAt} is after today (${today}). Give a day up to today.`);
      const isToday = asAt === today;

      const prices = newestPrices(ledger.prices, asAt);
      const open = [...accounts.values()].filter(account => account.isActive);
      const needed = ratesNeeded([...ledger.events, ...ledger.holdings], prices);
      const rates = await dayRatesFor(
        [display, ...(needed?.currencies ?? []), ...[...ledger.events, ...ledger.holdings, ...open].map(entry => entry.currency)],
        needed !== null && needed.from < asAt ? needed.from : asAt, asAt, loadRates
      );
      const rateInto = (target: string): RateOf => currency =>
        currency === target ? toDecimal(1) : rates?.(currency, target, asAt) ?? null;
      const inDisplay = rateInto(display);

      const portfolioIdOf = (accountId: string): string => portfolioOf.get(accountId) ?? accountId;
      const nameOf = (accountId: string): string => accounts.get(accountId)?.name ?? 'An account no longer here';
      const scope = buildHoldingsAsAt(ledger.events, ledger.holdings, prices, asAt, rates).positions
        .filter(position => only === null || portfolioIdOf(position.accountId) === only);
      const worth = (position: HeldPosition): DecimalInstance | null => {
        const rate = inDisplay(position.currency);
        return position.value === null || rate === null ? null : position.value.times(rate);
      };
      const held = scope.filter(position => matches(holding, position.securityName, position.symbol))
        .sort((a, b) => {
          const [worthA, worthB] = [worth(a), worth(b)];
          if (worthA !== null && worthB !== null && !worthA.eq(worthB)) return worthB.comparedTo(worthA);
          if ((worthA === null) !== (worthB === null)) return worthA === null ? 1 : -1;
          return byCodePoint(a.securityName, b.securityName) || byCodePoint(a.key, b.key);
        });
      if (held.length === 0 && holding !== undefined) {
        return refuse(`Nothing held on ${asAt} has a name or code containing "${holding}". Ask without it to see everything held.`);
      }

      const everything = addUp(scope, inDisplay);
      const shareOf = (value: DecimalInstance | null): string | null =>
        value === null || everything.missing.length > 0 ? null : percent(value, everything.value);
      const ownCurrency = new Map(ledger.holdings.map(row => [`${row.accountId}|${row.symbol}`, row.currency]));
      const described = (position: HeldPosition) => {
        const { currency, symbol, price, priceDate, value, gain } = position;
        const priced = ownCurrency.get(`${position.accountId}|${symbol}`) ?? currency;
        const old = isToday && symbol !== null && priceDate !== null
          ? outOfDateDays({ symbol, lastUpdated: localDate(priceDate), hasPrice: true }, localDate(today)) : null;
        return {
          holding: nameWithSymbol(position.securityName, symbol),
          portfolio: nameOf(portfolioIdOf(position.accountId)),
          units: position.quantity.toString(),
          price: price === null ? null : unitPrice(price, currency),
          price_date: priceDate,
          price_note: price === null
            ? `${prices.some(point => point.symbol === symbol) ? 'its price is in another currency and there is no exchange rate' : 'no price recorded'}, so it has no value or gain here`
            : old !== null ? `this price is ${old} days old`
              : symbol === null || !hasLivePrice(symbol) ? 'a price the person sets'
                : priced !== currency ? `priced in ${priced}, converted at the rate for the price's day` : null,
          cost: money(position.cost.toNumber(), currency),
          value: value === null ? null : money(value.toNumber(), currency),
          gain: gain === null ? null : money(gain.toNumber(), currency),
          gain_percent: gain === null ? null : percent(gain, position.cost),
          share_of_everything_held: shareOf(worth(position)),
        };
      };

      // The same share in two portfolios is two lines, and one answer.
      const bySecurity = new Map<string, HeldPosition[]>();
      for (const position of held) {
        const key = position.symbol ?? `name:${position.securityName}`;
        bySecurity.set(key, [...(bySecurity.get(key) ?? []), position]);
      }
      const inSeveral = [...bySecurity.values()].filter(group => group.length > 1).map(group => ({
        holding: nameWithSymbol(group[0].securityName, group[0].symbol),
        portfolios: group.length,
        units: group.reduce((sum, position) => sum.plus(position.quantity), ZERO).toString(),
        ...totalOf(group, display, inDisplay),
        share_of_everything_held: shareOf(addUp(group, inDisplay).value),
      }));

      // A whole portfolio is its ledger balance, which carries holdings at
      // cost, and what the prices have added since: the Investments page's sum.
      // Only today's balances are at hand, so a past day goes without.
      const valuation = buildInvestmentValuation(ledger.events, ledger.holdings, prices, rates);
      const roots = open.filter(account =>
        account.type === 'investment' && portfolioOf.get(account.id) === account.id && (only === null || account.id === only));
      const wholeIn = (rootIds: ReadonlySet<string>, currency: string) => {
        const members = open.filter(account => rootIds.has(portfolioIdOf(account.id)));
        // What an account's register holds beyond what its holdings cost.
        const beyondCost = (inside: boolean): Money => members.filter(({ id }) => rootIds.has(id) !== inside).flatMap(account => [
          { currency: account.currency, amount: toDecimal(account.balance) },
          ...scope.filter(position => position.accountId === account.id)
            .map(position => ({ currency: position.currency, amount: position.cost.negated() })),
        ]);
        const add = (amounts: Money) => sumInOneCurrency(amounts, rateInto(currency));
        const total = add(members.map(account => ({
          currency: account.currency, amount: toDecimal(account.balance).plus(valuation.deltaAt(account.id, asAt)),
        })));
        const cash = add(beyondCost(true));
        const own = add(beyondCost(false));
        const missing = [...new Set([...total.missing, ...cash.missing, ...own.missing])];
        if (missing.length > 0) return { no_total: noRate(missing) };
        const inItself = own.total.toDecimalPlaces(2);
        return {
          worth_with_cash: money(total.total.toNumber(), currency),
          cash_accounts: money(cash.total.toNumber(), currency),
          ...(inItself.isZero() ? {} : { in_the_portfolio_beyond_its_holdings: money(inItself.toNumber(), currency) }),
        };
      };
      const showWhole = isToday && holding === undefined;
      const portfolios = showWhole ? roots.map(root => ({
        portfolio: root.name,
        account_id: root.id,
        ...wholeIn(new Set([root.id]), root.currency),
        holdings: totalOf(scope.filter(position => portfolioIdOf(position.accountId) === root.id), root.currency, rateInto(root.currency)),
      })) : [];
      const allPortfolios = showWhole && roots.length > 1 ? wholeIn(new Set(roots.map(root => root.id)), display) : null;

      const converted = held.some(position => position.currency !== display);
      return withoutText(fitPage(held, page => {
        const body = {
          as_of: asAt,
          currency: display,
          ...(holding === undefined ? {} : { only_holdings_matching: holding }),
          all_holdings_below: totalOf(held, display, inDisplay),
          ...(allPortfolios === null ? {} : { all_portfolios: allPortfolios }),
          ...(showWhole ? { portfolios } : {}),
          holdings: page.map(described),
          ...(inSeveral.length === 0 ? {} : { held_in_more_than_one_portfolio: inSeveral }),
          left_out_of_this_list: held.length - page.length,
          basis: `${GAINS_ARE} Valued at the last price recorded on or before ${asAt}.` +
            `${converted ? ` Totals are in ${display} at the published rates for that day.` : ''}` +
            `${isToday ? '' : ' Cash is not included for a past day: reckley_list_accounts gives balances as of a day.'}`,
        };
        const wholeLine = (whole: ReturnType<typeof wholeIn>): string =>
          'no_total' in whole
            ? whole.no_total ?? ''
            : `worth ${whole.worth_with_cash}, with ${whole.cash_accounts} in its cash accounts` +
              `${whole.in_the_portfolio_beyond_its_holdings ? ` and ${whole.in_the_portfolio_beyond_its_holdings} in the portfolio itself beyond its holdings (uninvested money, or adjustments)` : ''}`;
        const lines = [
          `# Investments held on ${asAt}`,
          ...(held.length === 0 ? ['No holdings on this day.'] : [`All ${held.length} holdings below: ${totalLine(body.all_holdings_below)}`]),
          ...(allPortfolios === null ? [] : [`All portfolios: ${wholeLine(allPortfolios)}`]),
          ...(portfolios.length === 0 ? [] : ['', '## Portfolios']),
          ...portfolios.map(portfolio => `- ${portfolio.portfolio}: ${wholeLine(portfolio)} · its holdings ${totalLine(portfolio.holdings)}`),
          ...(body.holdings.length === 0 ? [] : ['', '## Holdings, largest first']),
          ...body.holdings.map(row =>
            `- ${row.holding} · ${row.portfolio} · ${row.units} units` +
            `${row.price === null ? '' : ` at ${row.price} (${row.price_date})`} · cost ${row.cost}` +
            `${row.value === null ? '' : ` · worth ${row.value} · gain ${row.gain}${row.gain_percent === null ? '' : ` (${row.gain_percent})`}`}` +
            `${row.share_of_everything_held === null ? '' : ` · ${row.share_of_everything_held} of everything held`}` +
            `${row.price_note === null ? '' : ` · ${row.price_note}`}`),
          ...(body.left_out_of_this_list > 0 ? [`…and ${body.left_out_of_this_list} smaller ones, counted in the totals; ask about one portfolio to see them all.`] : []),
          ...(inSeveral.length === 0 ? [] : ['', '## Held in more than one portfolio']),
          ...inSeveral.map(row =>
            `- ${row.holding}: ${row.units} units in ${row.portfolios} portfolios · ${totalLine(row)}` +
            `${row.share_of_everything_held === null ? '' : ` · ${row.share_of_everything_held} of everything held`}`),
          '',
          body.basis,
        ];
        return answered(body, lines, response_format);
      }));
    }
  );

  server.registerTool(
    'reckley_investment_trades',
    {
      title: 'Investment trades',
      description: `The trades recorded behind the person's holdings, newest first: bought, sold, dividends taken as new shares, share splits and write-offs, with units, price, charges and money, and the gain or loss on each sale. Totals for the dates asked about. Use it for "when did I buy X", "what did I sell last year", "how much have I made on sales".

Leave the dates out for the whole history. Quote the totals; never add the list up. The gain on a sale is worked out from the average cost of the units in that account, as the app's trading history does. It is not a tax calculation, and say so if tax is the question. A dividend paid as cash is not a trade: it is income in the ledger. Holdings added without their history have no trades here.`,
      inputSchema: z.strictObject({
        from: day.optional().describe('First day, YYYY-MM-DD'),
        to: day.optional().describe('Last day, YYYY-MM-DD'),
        account_id: accountArg,
        holding: holdingArg,
        response_format: responseFormat,
      }),
      annotations: READ_ONLY,
    },
    async ({ from, to, account_id, holding, response_format }) => {
      if (from !== undefined && to !== undefined && from > to) return refuse(`from (${from}) is after to (${to}); swap them.`);
      const ready = await read(port, now, account_id);
      if ('content' in ready) return ready;
      const { accounts, portfolioOf, only, ledger } = ready;
      const portfolioIdOf = (accountId: string): string => portfolioOf.get(accountId) ?? accountId;

      const bySecurity = new Map<string, InvestmentEvent[]>();
      for (const event of ledger.events) {
        if (only !== null && portfolioIdOf(event.accountId) !== only) continue;
        if (!matches(holding, event.securityName, event.symbol)) continue;
        const key = `${event.accountId}|${event.symbol ?? `name:${event.securityName}`}`;
        bySecurity.set(key, [...(bySecurity.get(key) ?? []), event]);
      }
      const inTime = (date: string): boolean => (from === undefined || date >= from) && (to === undefined || date <= to);
      const nothing = () => ({ bought: ZERO, reinvested: ZERO, sold: ZERO, gainOnSales: ZERO, writtenOff: ZERO });
      const totals = new Map<string, ReturnType<typeof nothing>>();
      const trades = [...bySecurity.values()].flatMap(events => {
        const byId = new Map(events.map(event => [event.id, event]));
        // Folded from the first trade whatever dates were asked for: what a
        // unit cost when it was sold depends on everything before.
        return buildSecurityRegister(events, []).lines.flatMap(line => {
          const event = line.eventId === undefined ? undefined : byId.get(line.eventId);
          if (event === undefined || !inTime(line.date)) return [];
          const { currency } = event;
          const total = totals.get(currency) ?? nothing();
          if (event.kind === 'buy') total.bought = total.bought.plus(line.amount);
          if (event.kind === 'reinvest') total.reinvested = total.reinvested.plus(line.amount);
          if (event.kind === 'sell') {
            total.sold = total.sold.plus(line.amount.abs());
            total.gainOnSales = total.gainOnSales.plus(line.realised ?? ZERO);
          }
          if (event.kind === 'write_off') total.writtenOff = total.writtenOff.plus(line.realised ?? ZERO);
          totals.set(currency, total);
          return [{
            date: line.date,
            holding: nameWithSymbol(event.securityName, event.symbol),
            portfolio: accounts.get(portfolioIdOf(event.accountId))?.name ?? 'An account no longer here',
            what: TRADE_WORDS[event.kind],
            units: event.kind === 'split'
              ? (line.ratio ? `${line.ratio.to.toString()} for every ${line.ratio.from.toString()}` : 'not said')
              : toDecimal(event.quantity).toString(),
            price: event.price === null ? null : unitPrice(toDecimal(event.price), currency),
            charges: event.fees === null || toDecimal(event.fees).isZero() ? null : money(toDecimal(event.fees).toNumber(), currency),
            money: event.kind === 'split' || event.kind === 'write_off' ? null : money(line.amount.abs().toNumber(), currency),
            gain: line.realised === null ? null : money(line.realised.toNumber(), currency),
            units_held_after: line.quantityAfter.toString(),
          }];
        });
      }).reverse().sort((a, b) => compareDays(b.date, a.date));

      return withoutText(fitPage(trades, page => {
        const body = {
          from: from ?? null,
          to: to ?? null,
          totals: [...totals].sort(([a], [b]) => byCodePoint(a, b)).map(([currency, total]) => ({
            currency,
            bought: money(total.bought.toNumber(), currency),
            sold: money(total.sold.toNumber(), currency),
            gain_on_sales: money(total.gainOnSales.toNumber(), currency),
            dividends_taken_as_new_shares: money(total.reinvested.toNumber(), currency),
            written_off: money(total.writtenOff.toNumber(), currency),
          })),
          trades: page,
          left_out_of_this_list: trades.length - page.length,
          basis: 'Gains on sales are against the average cost of the units in that account, and are not a tax calculation. Charges are already in what was paid and off what was received.',
        };
        const lines = [
          `# Trades${from ? ` from ${from}` : ''}${to ? ` to ${to}` : ''}`,
          ...body.totals.map(total =>
            `${total.currency}: bought ${total.bought} · sold ${total.sold} · gain on sales ${total.gain_on_sales}` +
            ` · dividends taken as new shares ${total.dividends_taken_as_new_shares} · written off ${total.written_off}`),
          '',
          ...(page.length === 0 ? ['No trades are recorded for this.'] : page.map(row =>
            `- ${row.date} · ${row.holding} · ${row.portfolio} · ${row.what} ${row.units}` +
            `${row.price === null ? '' : ` at ${row.price}`}${row.money === null ? '' : ` · ${row.money}`}` +
            `${row.charges === null ? '' : ` with charges of ${row.charges}`}${row.gain === null ? '' : ` · gain ${row.gain}`}` +
            ` · ${row.units_held_after} held after`)),
          ...(body.left_out_of_this_list > 0 ? [`…and ${body.left_out_of_this_list} earlier ones, counted in the totals; give dates or a holding to see them.`] : []),
          '',
          body.basis,
        ];
        return answered(body, lines, response_format);
      }));
    }
  );
}
