import type { Account, Category, Transaction, TransactionSplit } from '../types';
import { isCardAccountTypeValue } from './accountNumberInput';
import { dayOf } from './dayKey';
import { toDecimal, type DecimalInstance } from './decimal';
import { addDays } from './expectedItems';
import { buildCategoryKindLookup, classifyFlow, type FlowKind } from './incomeExpense';
import { resolveEffectiveOpeningDates } from './openingDates';
import { expandSplitTransactions, type SplitExpandedTransaction } from './transactionSplits';

/**
 * CASHFLOW (owner, 1 Jan 2027): did the real cash go up or down, and why?
 *
 * A different question from income and expenditure, so a different rule. It is
 * about ACCOUNTS, not categories: money that crosses the edge of the cash
 * accounts is cash in or cash out, whatever it was. Lending a business money
 * is a transfer and no expense, and it is still cash that has gone. Money
 * moved between two cash accounts has not crossed the edge, and is nothing.
 * A card purchase is nothing until the card is paid.
 *
 * ── IT HAS TO ADD UP ────────────────────────────────────────────────────────
 * The closing figure is walked from the accounts' own rows. The lines are
 * built separately, from split lines and categories. Opening, plus in, less
 * out must come to closing, and what does not is `unexplained`, which the
 * report says out loud.
 */

const CASH_TYPES: ReadonlySet<string> = new Set(['current', 'checking', 'savings', 'cash']);

/**
 * A current or savings account that stands on its own. One that sits inside
 * another account (an investment's cash) is that account's money, not this.
 */
export const isCashAccount = (account: Pick<Account, 'type' | 'parentAccountId'>): boolean =>
  CASH_TYPES.has(account.type) && !account.parentAccountId;

export type CashSide = 'in' | 'out';
/** What the person can leave out whole: paying a card is spending, so it is not a transfer here. */
export type CashKind = 'money' | 'cards' | 'transfers';

export interface CashflowLine {
  key: string;
  label: string;
  side: CashSide;
  kind: CashKind;
  /** What one answer covers: an account, or a category at the top of its group. */
  item: string;
  /** What it adds to its side: money back on an expense takes it down. */
  total: number;
  byMonth: number[];
  rows: SplitExpandedTransaction[];
}

export interface CashflowGroup extends Omit<CashflowLine, 'rows' | 'item'> {
  lines: CashflowLine[];
}

export interface CashflowMonth {
  /** YYYY-MM. */
  key: string;
  in: number;
  out: number;
  closing: number;
}

export interface Cashflow {
  opening: number;
  in: number;
  out: number;
  closing: number;
  /** Opening balances of accounts that began inside the period. */
  started: number;
  /** What changing exchange rates did to cash held in other currencies. */
  exchange: number;
  /** What the lines do not account for. Nothing, unless a split does not add up. */
  unexplained: number;
  months: CashflowMonth[];
  groups: CashflowGroup[];
  /** Cash accounts left out whole, because their currency has no rate. */
  withoutRate: string[];
}

export interface CashflowInput {
  /** Every account, closed ones included. */
  accounts: readonly Account[];
  /** The cash accounts the report is about. */
  cashIds: ReadonlySet<string>;
  transactions: readonly Transaction[];
  splits: TransactionSplit[];
  categories: Category[];
  range: { from: Date | null; to: Date | null };
  today: string;
  displayCurrency: string;
  /** What one unit of the account's money is worth on a day; null for no rate. */
  rateOn: (account: Account, day: string) => DecimalInstance | null;
}

const ZERO = toDecimal(0);
const ONE = toDecimal(1);

const monthsBetween = (from: string, to: string): string[] => {
  const months: string[] = [];
  let [year, month] = from.split('-').map(Number);
  for (let key = from.slice(0, 7); key <= to.slice(0, 7);) {
    months.push(key);
    month += 1;
    if (month > 12) { month = 1; year += 1; }
    key = `${year}-${String(month).padStart(2, '0')}`;
  }
  return months;
};

const lastDayOf = (month: string): string => {
  const [year, number] = month.split('-').map(Number);
  return `${month}-${String(new Date(year, number, 0).getDate()).padStart(2, '0')}`;
};

interface Filing {
  group: { key: string; label: string; kind: CashKind };
  line: { key: string; label: string };
  side: CashSide;
}

export function buildCashflow(input: CashflowInput): Cashflow {
  const { accounts, cashIds, transactions, categories, range, today } = input;
  const accountById = new Map(accounts.map(account => [account.id, account]));
  const categoryById = new Map(categories.map(category => [category.id, category]));
  const kinds = buildCategoryKindLookup(categories);

  // Money that has moved: a row dated later than today is not cash yet.
  const end = range.to === null || dayOf(range.to) > today ? today : dayOf(range.to);
  const openings = resolveEffectiveOpeningDates(accounts, transactions);
  const openedOn = (id: string): string | null => {
    const date = openings.get(id);
    return date === undefined ? null : dayOf(date);
  };

  const chosen = accounts.filter(account => cashIds.has(account.id));
  const isForeign = (account: Account): boolean => (account.currency || input.displayCurrency) !== input.displayCurrency;
  const rateFor = (account: Account, day: string): DecimalInstance | null =>
    isForeign(account) ? input.rateOn(account, day) : ONE;
  const unrated = chosen.filter(account => rateFor(account, end) === null);
  const counted = new Map(chosen.filter(account => !unrated.includes(account)).map(account => [account.id, account]));

  const mine = transactions.filter(row => counted.has(row.accountId) && dayOf(row.date) <= end);
  let start = range.from === null ? null : dayOf(range.from);
  if (start === null) {
    for (const day of [...mine.map(row => dayOf(row.date)), ...[...counted.keys()].map(openedOn)]) {
      if (day !== null && day <= end && (start === null || day < start)) start = day;
    }
  }
  const from = start ?? end;
  const months = from <= end ? monthsBetween(from, end) : [];
  const indexOfMonth = new Map(months.map((key, index) => [key, index]));
  const monthOf = (day: string): number => indexOfMonth.get(day.slice(0, 7)) ?? -1;
  const blank = (): DecimalInstance[] => months.map(() => ZERO);

  // ── The accounts' own rows: opening, and each month's close ──
  let opening = ZERO;
  let started = ZERO;
  let moved = ZERO;
  const closings = blank();
  const rowsOf = new Map<string, Transaction[]>();
  for (const row of mine) {
    const rows = rowsOf.get(row.accountId);
    if (rows) rows.push(row);
    else rowsOf.set(row.accountId, [row]);
  }
  for (const account of counted.values()) {
    const began = openedOn(account.id);
    const lump = toDecimal(account.openingBalance ?? 0);
    let held = began === null || began < from ? lump : ZERO;
    const native = blank();
    for (const row of rowsOf.get(account.id) ?? []) {
      const day = dayOf(row.date);
      if (day < from) { held = held.plus(row.amount); continue; }
      const index = monthOf(day);
      native[index] = native[index].plus(row.amount);
      moved = moved.plus(toDecimal(row.amount).times(rateFor(account, day) ?? ZERO));
    }
    opening = opening.plus(held.times(rateFor(account, addDays(from, -1)) ?? ZERO));
    if (began !== null && began >= from && began <= end) {
      native[monthOf(began)] = native[monthOf(began)].plus(lump);
      started = started.plus(lump.times(rateFor(account, began) ?? ZERO));
    }
    months.forEach((month, index) => {
      held = held.plus(native[index]);
      const day = lastDayOf(month) < end ? lastDayOf(month) : end;
      closings[index] = closings[index].plus(held.times(rateFor(account, day) ?? ZERO));
    });
  }
  const closing = closings[closings.length - 1] ?? opening;

  // ── What it was: the lines ──
  const accountOfRow = new Map(transactions.map(row => [row.id, row.accountId]));
  const otherAccountOf = (row: SplitExpandedTransaction): Account | undefined => {
    const id = row.transferAccountId
      ?? categoryById.get(row.category)?.accountId
      ?? (row.linkedTransferId ? accountOfRow.get(row.linkedTransferId) : undefined);
    return id ? accountById.get(id) : undefined;
  };

  /** Where a row that crossed the edge belongs; null for a move between two cash accounts. */
  const fileOf = (row: SplitExpandedTransaction, kind: FlowKind): Filing | null => {
    const side: CashSide = row.amount >= 0 ? 'in' : 'out';
    if (kind === 'transfer') {
      const other = otherAccountOf(row);
      if (other && counted.has(other.id)) return null;
      const isCard = other !== undefined && isCardAccountTypeValue(other.type);
      return {
        side,
        group: isCard
          ? { key: 'cards', label: side === 'out' ? 'Credit card payments' : 'From credit cards', kind: 'cards' }
          : { key: 'transfers', label: side === 'out' ? 'To your other accounts' : 'From your other accounts', kind: 'transfers' },
        line: other ? { key: other.id, label: other.name } : { key: 'unknown', label: 'A transfer with no other account named' },
      };
    }
    if (kind === 'income' || kind === 'expense') {
      const category = categoryById.get(row.category);
      const parent = category?.parentId ? categoryById.get(category.parentId) : undefined;
      // A group directly under Income or Expense stands at the top by itself.
      const top = parent && parent.level !== 'type' ? parent : category;
      return {
        side: kind === 'income' ? 'in' : 'out',
        group: { key: top?.id ?? '', label: top?.name ?? '', kind: 'money' },
        line: { key: category?.id ?? '', label: category?.name ?? '' },
      };
    }
    // An adjustment is neither income nor spending, but in a cash account it
    // moved the cash: it goes by its own category's name, on the side it moved.
    const own = kind === 'revaluation' ? categoryById.get(row.category) : undefined;
    const named = own ? { key: own.id, label: own.name } : { key: 'unfiled', label: 'No category yet' };
    return { side, group: { ...named, kind: 'money' }, line: named };
  };

  interface Draft { label: string; byMonth: DecimalInstance[]; rows: SplitExpandedTransaction[] }
  interface GroupDraft { label: string; side: CashSide; kind: CashKind; lines: Map<string, Draft> }
  const drafts = new Map<string, GroupDraft>();
  const add = (filing: Filing, index: number, worth: DecimalInstance, row: SplitExpandedTransaction): void => {
    const key = `${filing.side}:${filing.group.key}`;
    const group = drafts.get(key) ?? { label: filing.group.label, side: filing.side, kind: filing.group.kind, lines: new Map<string, Draft>() };
    const line = group.lines.get(filing.line.key) ?? { label: filing.line.label, byMonth: blank(), rows: [] };
    line.byMonth[index] = line.byMonth[index].plus(filing.side === 'in' ? worth : worth.negated());
    line.rows.push(row);
    group.lines.set(filing.line.key, line);
    drafts.set(key, group);
  };

  const between = months.map(() => ({ net: ZERO, rows: [] as { row: SplitExpandedTransaction; worth: DecimalInstance }[] }));
  for (const row of expandSplitTransactions(mine.filter(entry => dayOf(entry.date) >= from), input.splits)) {
    const day = dayOf(row.date);
    const index = monthOf(day);
    const account = counted.get(row.accountId);
    if (!account || index === -1) continue;
    const worth = toDecimal(row.amount).times(rateFor(account, day) ?? ZERO);
    const filing = fileOf(row, classifyFlow(row, kinds));
    if (filing) { add(filing, index, worth, row); continue; }
    between[index].net = between[index].net.plus(worth);
    between[index].rows.push({ row, worth });
  }
  // Two sides in one month cancel out and are not drawn. What is left is real:
  // one side missing, or its two sides in different months or currencies.
  between.forEach(({ net, rows }, index) => {
    if (net.toDecimalPlaces(2).isZero()) return;
    const side: CashSide = net.greaterThan(0) ? 'in' : 'out';
    const worthOf = new Map(rows.map(({ row, worth }) => [row.id, worth]));
    for (const { row, worth } of rows) {
      // Both sides here and equal: this pair is not what is left over.
      const other = row.linkedTransferId ? worthOf.get(row.linkedTransferId) : undefined;
      if (other && worth.plus(other).isZero()) continue;
      add({
        side,
        group: { key: 'between', label: 'Between these accounts, one side only', kind: 'transfers' },
        line: { key: 'between', label: 'Between these accounts, one side only' },
      }, index, worth, row);
    }
  });

  const sum = (values: readonly DecimalInstance[]): DecimalInstance => values.reduce((total, value) => total.plus(value), ZERO);
  const sides: Record<CashSide, DecimalInstance[]> = { in: blank(), out: blank() };
  const groups = [...drafts].map(([key, draft]): CashflowGroup => {
    const perMonth = blank();
    const lines = [...draft.lines].map(([lineKey, line]): CashflowLine => {
      line.byMonth.forEach((value, index) => {
        perMonth[index] = perMonth[index].plus(value);
        sides[draft.side][index] = sides[draft.side][index].plus(value);
      });
      return { key: `${key}:${lineKey}`, label: line.label, side: draft.side, kind: draft.kind, item: draft.kind === 'money' ? key.slice(draft.side.length + 1) : lineKey, total: sum(line.byMonth).toNumber(), byMonth: line.byMonth.map(value => value.toNumber()), rows: line.rows };
    }).sort((a, b) => b.total - a.total);
    return { key, label: draft.label, side: draft.side, kind: draft.kind, total: sum(perMonth).toNumber(), byMonth: perMonth.map(value => value.toNumber()), lines };
  }).sort((a, b) => b.total - a.total);

  const cashIn = sum(sides.in);
  const cashOut = sum(sides.out);
  return {
    opening: opening.toNumber(),
    in: cashIn.toNumber(),
    out: cashOut.toNumber(),
    closing: closing.toNumber(),
    started: started.toNumber(),
    exchange: closing.minus(opening).minus(started).minus(moved).toDecimalPlaces(2).toNumber(),
    // Pennies: below one is the rounding of a rate, not money.
    unexplained: moved.minus(cashIn.minus(cashOut)).toDecimalPlaces(2).toNumber(),
    months: months.map((key, index) => ({
      key, in: sides.in[index].toNumber(), out: sides.out[index].toNumber(), closing: closings[index].toNumber(),
    })),
    groups,
    withoutRate: unrated.map(account => account.name),
  };
}

export interface CountedCashflow {
  in: number;
  out: number;
  /** What was left out of each side. Said beside them, or the report would not add up. */
  leftOutOfIn: number;
  leftOutOfOut: number;
  months: { in: number; out: number }[];
}

/** The two sides with only the lines the person counts. The cash itself does not change. */
export function countCashflow(flow: Cashflow, counts: (line: CashflowLine) => boolean): CountedCashflow {
  const counted = { in: ZERO, out: ZERO };
  const left = { in: ZERO, out: ZERO };
  const months = flow.months.map(() => ({ in: ZERO, out: ZERO }));
  for (const line of flow.groups.flatMap(group => group.lines)) {
    const into = counts(line) ? counted : left;
    into[line.side] = into[line.side].plus(line.total);
    if (into === counted) line.byMonth.forEach((value, index) => { months[index][line.side] = months[index][line.side].plus(value); });
  }
  return {
    in: counted.in.toNumber(), out: counted.out.toNumber(), leftOutOfIn: left.in.toNumber(), leftOutOfOut: left.out.toNumber(),
    months: months.map(month => ({ in: month.in.toNumber(), out: month.out.toNumber() })),
  };
}
