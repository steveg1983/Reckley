import { readFileSync } from 'node:fs';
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
