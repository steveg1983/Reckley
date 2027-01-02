import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * Lists drawn as a table on a wide screen and stacked on a phone. A test here
 * has no layout to measure, so this holds the two rules that failed unseen
 * (1 Jan 2027): a scroller hides the last column, which is the amount or the
 * row's own button; and a cell as wide as the row pushes what follows it onto
 * a line of its own, unless it is placed.
 */
const STACKED = [
  'src/components/IncomeExpenseBreakdownModal.tsx',
  'src/components/TransferSweepModal.tsx',
  'src/components/DismissedPayeeSuggestions.tsx',
  'src/components/sweeps/DismissedSuggestionsSection.tsx',
  'src/components/CSVImportWizard.tsx',
  'src/components/DuplicateSweepModal.tsx',
];

describe('lists that stack on a phone', () => {
  it.each(STACKED)('%s keeps its last column on the screen', file => {
    const source = readFileSync(join(process.cwd(), file), 'utf8');
    expect(source).not.toMatch(/(?<!:)overflow-x-auto/);
    const cells = [...source.matchAll(/<td\b[^>]*?className=(?:"([^"]*)"|\{`([^`]*)`\})/g)].map(m => m[1] ?? m[2]);
    const spanning = cells.filter(c => /(?<![\w:-])col-span-/.test(c));
    expect(spanning.filter(c => !/(?<![\w:-])(row-start-|order-last)/.test(c))).toEqual([]);
  });
});

/**
 * Words beside buttons that cannot shrink. The words can, down to nothing:
 * on a phone the Trash spelled a name one letter to a line, and Archive drew
 * no account name at all. Either side takes the whole row there.
 */
const WORDS_BESIDE_BUTTONS = [
  'src/pages/Trash.tsx',
  'src/pages/PastImports.tsx',
  'src/components/attachments/AttachmentItem.tsx',
  'src/components/ArchiveManager.tsx',
  'src/components/BankConnections.tsx',
];

describe('rows with buttons, on a phone', () => {
  it.each(WORDS_BESIDE_BUTTONS)('%s gives the words or the buttons a row of their own', file => {
    const source = readFileSync(join(process.cwd(), file), 'utf8');
    expect(source).toMatch(/w-full sm:w-auto|basis-full sm:basis-0/);
  });
});

describe('an iPad held upright is given every figure', () => {
  // The balance is beside the name on a phone and in its column above that. One
  // copy stopped at 640px and the other began at 1024px, so an iPad had neither.
  it('hands an account balance from its name to its column at one width', () => {
    const page = readFileSync(join(process.cwd(), 'src/pages/Accounts.tsx'), 'utf8');
    const columns = readFileSync(join(process.cwd(), 'src/components/AccountRowColumns.tsx'), 'utf8');
    const besideTheName = [...page.matchAll(/`(\w+):hidden shrink-0 text-(?:base|sm) font-semibold tabular-nums/g)].map(m => m[1]);
    const inItsColumn = /smOnly \? 'relative hidden (\w+):block/.exec(columns)?.[1];

    expect(besideTheName).toHaveLength(2);
    expect(new Set([...besideTheName, inItsColumn]).size).toBe(1);
  });

  it('keeps a menu\'s words clear of its arrow whatever padding it asks for', () => {
    const css = readFileSync(join(process.cwd(), 'src/index.css'), 'utf8');
    expect(css).toMatch(/select:not\(\[class\*='pr-'\]\) \{\s*padding-right/);
  });
});

/**
 * A name with no spaces cannot wrap, so one long category widened the whole
 * table and took the last digits of every amount off a phone (2 Jan 2027).
 */
describe('report tables, on a phone', () => {
  const folder = join(process.cwd(), 'src/pages/reports');
  const reports = readdirSync(folder)
    .filter(file => file.endsWith('.tsx'))
    .filter(file => {
      const source = readFileSync(join(folder, file), 'utf8');
      return source.includes('COLUMN_FROM') && source.includes('scope="row"');
    });

  it('finds the reports it is about', () => {
    expect(reports).toContain('SpendingByCategoryReport.tsx');
    expect(reports.length).toBeGreaterThan(5);
  });

  it.each(reports)('%s lets a long name wrap', file => {
    expect(readFileSync(join(folder, file), 'utf8')).toMatch(/<th scope="row"[^>]*\$\{NAME_WRAPS\}/);
  });
});

/**
 * The same name, where it is not a report (2 Jan 2027): Find's account and
 * category columns took the amounts off an upright iPad, an account's name was
 * printed over its own balance on the Dashboard, and two charts drew their
 * longest names off the left-hand edge.
 */
describe('a long name with no spaces, elsewhere', () => {
  const source = (file: string): string => readFileSync(join(process.cwd(), file), 'utf8');

  it('wraps in every column of Find that holds one', () => {
    const find = source('src/pages/Find.tsx');
    for (const column of ['accountName(transaction.accountId)', 'categoryLabel(transaction) ||']) {
      const cell = find.split('<td ').find(part => part.includes('table-cell') && part.includes(`{${column}`));
      expect(cell).toContain('NAME_WRAPS');
    }
  });

  it('wraps on the Dashboard account cards', () => {
    expect(source('src/components/dashboard/ImprovedDashboard.tsx')).toMatch(/break-words">\s*<p className="[^"]*">\s*\{account\.name\}/);
  });

  it('wraps in the window behind every figure, whose own width never grows', () => {
    const cells = source('src/components/IncomeExpenseBreakdownModal.tsx').match(/<td [^>]*\$\{WRAPS\}/g);
    expect(cells).toHaveLength(3);
  });

  it.each(['SpendingByPayeeReport.tsx', 'PeriodComparisonReport.tsx'])('is shortened on the axis of %s', file => {
    expect(source(`src/pages/reports/${file}`)).toContain('chartAxisName(name, ');
  });
});

describe('the Portfolio tab, on a phone', () => {
  // Price, value and gain were all off the right-hand edge, with any name.
  it('draws two columns, and says the rest beneath them', () => {
    const view = readFileSync(join(process.cwd(), 'src/components/InvestmentMarketView.tsx'), 'utf8');
    expect(view.match(/<th scope="col" className="/g)).toHaveLength(2);
    expect(view.match(/<th scope="col" className=\{`\$\{COLUMN_FROM\.md\}/g)).toHaveLength(4);
    expect(view.match(/<NarrowLine until="md"/g)).toHaveLength(3);
  });
});
