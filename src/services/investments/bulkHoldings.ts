/**
 * MANY HOLDINGS AT ONCE: a table pasted from a spreadsheet, or a statement's
 * CSV file, read into rows a person checks before anything is saved.
 *
 * Built after entering fifty-four holdings one form at a time (26 Dec 2026).
 * Everything here is reading and checking. Saving goes through the same
 * writer the one-holding form uses (pages/Investments), so a holding entered
 * here is the same holding, with the same register rows and history.
 *
 * ── WHAT IS NEVER GUESSED ──────────────────────────────────────────────────
 * Columns are matched by their headings and shown for correction. A row with
 * no ticker is a holding whose price the person sets; its name is never
 * turned into a ticker for them, because the wrong share at a real price
 * looks right. A row that cannot be read whole says what is missing and is not
 * saved, and a row with no units (a subtotal, a cash line) is listed as left
 * out rather than dropped in silence.
 */
import { parseMoneyInput, parseUnitPriceInput, toDecimal, type DecimalInstance } from '../../utils/decimal';
import { tokenizeCsv } from '../../utils/csvTokenizer';
import { inferDateFormat, parseCsvDateCell, resolveDateFormat, type CsvDateFormat } from '../../utils/csvDateFormat';
import { FUTURE_DATE_MESSAGE, isAfterToday } from '../../utils/futureDate';
import { hasLivePrice } from './livePrice';

/** What a column can be. */
export const BULK_FIELDS = ['name', 'ticker', 'code', 'units', 'cost', 'unitCost', 'price', 'date', 'currency'] as const;
export type BulkField = (typeof BULK_FIELDS)[number];
/** Column index per field; absent when the table has no such column. */
export type BulkMapping = Partial<Record<BulkField, number>>;

export interface BulkTable {
  /** One per column: the heading, or what the first row holds when there is none. */
  headings: string[];
  rows: string[][];
}

/** A row under review. Every figure is the text in its box. */
export interface BulkRow {
  id: string;
  name: string;
  ticker: string;
  /** An ISIN or SEDOL from the statement: what Find searches for. Never stored. */
  code: string;
  units: string;
  /** All in, in the ACCOUNT's money. */
  cost: string;
  /** Today's price of one unit in the security's own currency, if stated. */
  price: string;
  /** YYYY-MM-DD, or '' to take the shared date. */
  date: string;
  /** A date in the table that could not be read, so it is asked for and never replaced in silence. */
  unreadDate: string;
  /** The security's own currency; '' until something says. */
  currency: string;
  /** Account money for one unit of the security's currency; '' when they agree. */
  rate: string;
}

/** An empty line to fill in by hand. */
export const emptyBulkRow = (id: string): BulkRow => ({
  id, name: '', ticker: '', code: '', units: '', cost: '', price: '', date: '', unreadDate: '', currency: '', rate: ''
});

const HEADINGS: ReadonlyArray<readonly [BulkField, RegExp]> = [
  ['code', /\b(isin|sedol)\b/],
  ['ticker', /\b(ticker|symbol|epic|tidm)\b/],
  ['currency', /\b(currency|ccy)\b/],
  ['date', /\b(date|bought|acquired)\b/],
  // Before `cost`: "average cost" and "cost per unit" are prices of one unit.
  ['unitCost', /\b(average|avg|unit) (unit )?(cost|price)\b|\b(cost|paid) (per|\/) ?(unit|share)\b|\b(purchase|buy) price\b/],
  ['cost', /\b(cost|invested|consideration|total paid)\b/],
  ['units', /\b(units?|quantity|qty|shares|nominal|holding size|units held)\b/],
  ['price', /\bprice\b/],
  ['name', /\b(name|holding|security|stock|investment|description|asset|fund|instrument)\b/]
];

const plain = (heading: string): string => heading.toLowerCase().replace(/[_\s]+/g, ' ').trim();

/** Which column is which, by its heading. The first column to match a field has it. */
export function matchColumns(headings: readonly string[]): BulkMapping {
  const mapping: BulkMapping = {};
  headings.forEach((heading, index) => {
    const field = HEADINGS.find(([candidate, words]) =>
      mapping[candidate] === undefined && words.test(plain(heading))
    )?.[0];
    if (field !== undefined) mapping[field] = index;
  });
  return mapping;
}

/** A statement opens with a title and a client's name before its headings. */
const HEADING_SEARCH_ROWS = 15;

/** A quote never closed swallows every line after it, so such a file is not read at all. */
const commaCells = (text: string): string[][] => {
  const read = tokenizeCsv(text);
  return read.unterminatedQuoteLine === null ? read.records.map((record) => record.cells) : [];
};

/**
 * The pasted text as a table. A spreadsheet copies its cells with tabs
 * between them; a file has commas. Null when it cannot be read as one.
 */
export function readBulkTable(text: string): BulkTable | null {
  const cells = text.includes('\t')
    ? text
        .split(/\r?\n/)
        .map((line) => line.split('\t').map((cell) => cell.trim().replace(/^"(.*)"$/, '$1')))
        .filter((row) => row.some((cell) => cell !== ''))
    : commaCells(text);
  if (cells.length === 0) return null;

  const width = Math.max(...cells.map((row) => row.length));
  const rows = cells.map((row) => Array.from({ length: width }, (_, index) => row[index] ?? ''));

  const at = rows
    .slice(0, HEADING_SEARCH_ROWS)
    .findIndex((row) => {
      const found = matchColumns(row);
      return found.units !== undefined && Object.keys(found).length >= 2;
    });
  if (at === -1) return { headings: rows[0].map((cell) => cell || '(empty)'), rows };
  return { headings: rows[at], rows: rows.slice(at + 1) };
}

/** Money or a price as typed, currency words and signs off, pence turned to pounds. */
const figureText = (text: string): string => {
  // U+FFFD is a pound sign from a file that was not saved as UTF-8.
  const bare = text.replace(/[£$€,\s\uFFFD]/g, '').replace(/GB[Xp]/g, 'p').replace(/^p(.+)$/, '$1p');
  const cleaned = bare.replace(/^[A-Z]{3}|[A-Z]{3}$/g, '');
  const pence = /^(\d*\.?\d+)p$/i.exec(cleaned);
  return pence ? toDecimal(pence[1]).dividedBy(100).toString() : cleaned;
};

const positive = (text: string): DecimalInstance | null => {
  const cleaned = figureText(text);
  if (!/^(\d+(\.\d*)?|\.\d+)$/.test(cleaned)) return null;
  const value = toDecimal(cleaned);
  return value.greaterThan(0) ? value : null;
};

export interface BulkReading {
  rows: BulkRow[];
  /** Lines with no units on them, by what they say. */
  leftOut: string[];
}

/** The table's lines as rows to check. `fallbackFormat` decides 03/04/2026 when nothing else does. */
export function readBulkRows(
  table: BulkTable,
  mapping: BulkMapping,
  fallbackFormat: CsvDateFormat
): BulkReading {
  const cell = (row: readonly string[], field: BulkField): string => {
    const index = mapping[field];
    return index === undefined ? '' : (row[index] ?? '').trim();
  };
  const samples = table.rows
    .map((row, index) => ({ value: cell(row, 'date'), line: index + 1 }))
    .filter((sample) => sample.value !== '');
  const format = resolveDateFormat('auto', inferDateFormat(samples)) ?? fallbackFormat;

  const rows: BulkRow[] = [];
  const leftOut: string[] = [];
  table.rows.forEach((row, index) => {
    const units = positive(cell(row, 'units'));
    if (units === null) {
      leftOut.push(row.filter((text) => text !== '').slice(0, 2).join(' ') || `Line ${index + 1}`);
      return;
    }
    const stated = positive(cell(row, 'cost'));
    const each = positive(cell(row, 'unitCost'));
    const cost = stated ?? (each === null ? null : each.times(units));
    const dateText = cell(row, 'date');
    const date = parseCsvDateCell(dateText, format);
    const currencyText = cell(row, 'currency');
    // GBX and GBp are pence: the money is pounds, the price a hundredth.
    const inPence = /^GB[Xp]$/.test(currencyText);
    const currency = inPence ? 'GBP' : currencyText.toUpperCase();
    const price = positive(cell(row, 'price'));
    rows.push({
      id: `row-${index}`,
      name: cell(row, 'name'),
      ticker: cell(row, 'ticker').toUpperCase(),
      code: cell(row, 'code').toUpperCase(),
      units: units.toString(),
      cost: cost === null ? '' : cost.toDecimalPlaces(2).toString(),
      price: price === null ? '' : (inPence ? price.dividedBy(100) : price).toString(),
      date: date.ok ? date.iso : '',
      unreadDate: date.ok ? '' : dateText,
      currency: /^[A-Z]{3}$/.test(currency) ? currency : '',
      rate: ''
    });
  });
  return { rows, leftOut };
}

/** A row that can be saved, in figures. */
export interface BulkHolding {
  symbol: string;
  name: string;
  units: DecimalInstance;
  cost: DecimalInstance;
  currency: string;
  rate: DecimalInstance | null;
  /** Null when none was given. */
  price: DecimalInstance | null;
  date: string;
}

export type BulkCheck = { ok: true; holding: BulkHolding } | { ok: false; problem: string };

/** The symbol a row is kept under: its ticker, or its name when it has none. */
export const bulkSymbol = (row: Pick<BulkRow, 'name' | 'ticker'>): string =>
  (row.ticker.trim() || row.name.trim().replace(/\s+/g, ' ')).toUpperCase();

/** What is wrong with one row, or the holding it describes. */
export function checkBulkRow(
  row: BulkRow,
  context: {
    accountCurrency: string;
    sharedDate: string;
    /** Symbols this account holds already. */
    held: ReadonlySet<string>;
    /** Symbols that more than one row under review has. */
    repeated: ReadonlySet<string>;
  }
): BulkCheck {
  const no = (problem: string): BulkCheck => ({ ok: false, problem });
  const symbol = bulkSymbol(row);
  if (symbol === '') return no('Give it a name or a ticker.');
  if (row.ticker.trim() !== '' && !hasLivePrice(symbol)) {
    return no('That is not a ticker. Clear it and use the name instead.');
  }
  if (context.held.has(symbol)) {
    return no('This account already holds it. Open that holding and use Buy more instead.');
  }
  if (context.repeated.has(symbol)) return no('This is here twice. Put the units and cost on one line.');

  const units = positive(row.units);
  if (units === null) return no('Units must be a positive number.');
  const cost = parseMoneyInput(row.cost);
  if (cost === null || cost <= 0) return no(`Enter what it cost in total, in ${context.accountCurrency}.`);

  // A holding with no ticker has no exchange to say otherwise.
  const currency = row.currency || (row.ticker.trim() === '' ? context.accountCurrency : '');
  if (currency === '') return no('Choose the currency it is priced in.');
  let rate: DecimalInstance | null = null;
  if (currency !== context.accountCurrency) {
    rate = positive(row.rate);
    if (rate === null) return no(`Enter the rate: how much 1 ${currency} was in ${context.accountCurrency}.`);
  }

  if (row.date === '' && row.unreadDate !== '') {
    return no(`“${row.unreadDate}” could not be read as a date. Choose the day it was bought.`);
  }
  const date = row.date || context.sharedDate;
  if (date === '') return no('Enter the date it was bought.');
  if (isAfterToday(date)) return no(FUTURE_DATE_MESSAGE);

  const price = row.price.trim() === '' ? null : parseUnitPriceInput(row.price);
  if (row.price.trim() !== '' && (price === null || price <= 0)) {
    return no('The price now must be a positive amount, or empty.');
  }
  return {
    ok: true,
    holding: {
      symbol,
      name: row.name.trim() || symbol,
      units,
      cost: toDecimal(cost),
      currency,
      rate,
      price: price === null ? null : toDecimal(price),
      date
    }
  };
}

/** Symbols more than one of these rows has. */
export function repeatedSymbols(rows: readonly BulkRow[]): Set<string> {
  const seen = new Set<string>();
  const repeated = new Set<string>();
  for (const row of rows) {
    const symbol = bulkSymbol(row);
    if (symbol === '') continue;
    if (seen.has(symbol)) repeated.add(symbol);
    seen.add(symbol);
  }
  return repeated;
}

/**
 * Whether the statement's price and the live one are too far apart to be the
 * same security. A quarter allows for a statement some weeks old; pence read
 * as pounds, or another company's ticker, is far past it.
 */
export function pricesDisagree(stated: DecimalInstance, live: DecimalInstance): boolean {
  return stated.minus(live).abs().greaterThan(live.times('0.25'));
}

/**
 * The holding is in the ledger, and something that goes with it is not. A
 * list of rows must not offer to save such a row again: that would hold the
 * shares twice.
 */
export class HoldingPartlySavedError extends Error {}
