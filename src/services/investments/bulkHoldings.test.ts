import { describe, expect, it } from 'vitest';
import {
  checkBulkRow,
  emptyBulkRow,
  matchColumns,
  pricesDisagree,
  readBulkRows,
  readBulkTable,
  repeatedSymbols,
  type BulkRow
} from './bulkHoldings';
import { toDecimal } from '../../utils/decimal';

// Every security and figure here is invented.
const read = (text: string) => {
  const table = readBulkTable(text);
  if (table === null) throw new Error('not read');
  return { table, ...readBulkRows(table, matchColumns(table.headings), 'DD/MM/YYYY') };
};

const row = (over: Partial<BulkRow> = {}): BulkRow => ({
  ...emptyBulkRow('r'), name: 'Alphabet Soup', ticker: 'ABC.L', units: '100', cost: '1000', currency: 'GBP', ...over
});

const context = {
  accountCurrency: 'GBP',
  sharedDate: '2020-01-05',
  held: new Set<string>(),
  repeated: new Set<string>()
};

const problem = (over: Partial<BulkRow>, more: Partial<typeof context> = {}): string => {
  const check = checkBulkRow(row(over), { ...context, ...more });
  return check.ok ? '' : check.problem;
};

describe('reading a table', () => {
  it('reads lines copied from a spreadsheet', () => {
    const { rows } = read('Name\tTicker\tUnits\tTotal cost\tDate bought\nAlphabet Soup\tabc.l\t1,250\t£12,500.50\t03/04/2025');
    expect(rows[0]).toMatchObject({ name: 'Alphabet Soup', ticker: 'ABC.L', units: '1250', cost: '12500.5', date: '2025-04-03' });
  });

  it('finds the headings under a statement’s title, and lists the lines with no units', () => {
    const { rows, leftOut } = read(
      'Valuation at 5 January\n\nSecurity,Quantity,Book cost\n"Soup, plc",10,"1,000"\nCash,,250\nTotal,,1250'
    );
    expect(rows.map((r) => r.name)).toEqual(['Soup, plc']);
    expect(leftOut).toEqual(['Cash 250', 'Total 1250']);
  });

  it('tells a cost per unit from a total, and multiplies it out', () => {
    expect(matchColumns(['Average cost', 'Total cost', 'Price', 'ISIN'])).toEqual({ unitCost: 0, cost: 1, price: 2, code: 3 });
    expect(read('Name\tUnits\tAverage cost\nSoup\t200\t1.2345').rows[0].cost).toBe('246.9');
  });

  it('turns pence into pounds, by the figure or by the currency', () => {
    expect(read('Name\tUnits\tPrice\nSoup\t1\t250.5p').rows[0].price).toBe('2.505');
    expect(read('Name\tUnits\tPrice\tCurrency\nSoup\t1\t250.5\tGBX').rows[0]).toMatchObject({ price: '2.505', currency: 'GBP' });
  });

  it('refuses a file with a quote never closed rather than losing the lines after it', () => {
    expect(readBulkTable('Name,Units\n"Soup,10\nStew,20')).toBeNull();
    expect(readBulkTable('  \n')).toBeNull();
  });

  it('keeps a date it cannot read, to be asked for', () => {
    const { rows } = read('Name\tUnits\tCost\tDate\nSoup\t1\t5\tsometime');
    expect(rows[0]).toMatchObject({ date: '', unreadDate: 'sometime' });
    expect(problem(rows[0])).toMatch(/“sometime” could not be read as a date/);
  });
});

describe('checking a line', () => {
  it('passes a whole line, taking the shared date when it has none', () => {
    const check = checkBulkRow(row(), context);
    expect(check).toMatchObject({ ok: true, holding: { symbol: 'ABC.L', date: '2020-01-05', rate: null, price: null } });
  });

  it('keeps a holding with no ticker under its name, in the account’s currency', () => {
    const check = checkBulkRow(row({ ticker: '', name: 'Example  9% note', currency: '' }), context);
    expect(check).toMatchObject({ ok: true, holding: { symbol: 'EXAMPLE 9% NOTE', currency: 'GBP' } });
  });

  it('says what is missing', () => {
    expect(problem({ units: '0' })).toMatch(/Units/);
    expect(problem({ cost: '' })).toMatch(/what it cost in total, in GBP/);
    expect(problem({ currency: '' })).toMatch(/Choose the currency/);
    expect(problem({ currency: 'USD' })).toMatch(/how much 1 USD was in GBP/);
    expect(problem({ currency: 'USD', rate: '0.8' })).toBe('');
    expect(problem({ ticker: 'NOT A TICKER' })).toMatch(/not a ticker/);
    expect(problem({ price: '-1' })).toMatch(/price now/);
    expect(problem({ date: '2999-01-01' })).toMatch(/after today/);
  });

  it('refuses one the account holds, and one that is here twice', () => {
    expect(problem({}, { held: new Set(['ABC.L']) })).toMatch(/Buy more/);
    const twice = repeatedSymbols([row(), row({ id: 'r2' }), row({ id: 'r3', ticker: 'XYZ.L' })]);
    expect([...twice]).toEqual(['ABC.L']);
    expect(problem({}, { repeated: twice })).toMatch(/twice/);
  });
});

describe('pricesDisagree', () => {
  it('lets a month’s movement pass and catches pence read as pounds', () => {
    expect(pricesDisagree(toDecimal(11), toDecimal(10))).toBe(false);
    expect(pricesDisagree(toDecimal(1100), toDecimal(11))).toBe(true);
  });
});
