import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * A report's figure is its last column, so a table that scrolls sideways on a
 * phone opens with the money off the edge. A test here has no layout to
 * measure, so this holds the two ways out: hide columns behind COLUMN_FROM and
 * say them in a NarrowLine, or fit every column with narrower phone spacing.
 */
const FITTED_WHOLE = new Set(['IncomeSpendingOverTimeReport.tsx']);
const folder = join(process.cwd(), 'src/pages/reports');
const withTables = readdirSync(folder)
  .filter(name => name.endsWith('.tsx'))
  .map(name => ({ name, source: readFileSync(join(folder, name), 'utf8') }))
  .filter(({ source }) => source.includes('<table'));

describe('report tables on a phone', () => {
  it('reads the reports it is about', () => {
    expect(withTables.length).toBeGreaterThanOrEqual(8);
  });

  it.each(withTables)('$name keeps its figure on the screen', ({ name, source }) => {
    // A floor under a column that is always drawn is what pushed the figures off.
    const floors = source.split('\n').filter(line => /[\s"`]min-w-\[/.test(line) && !line.includes('COLUMN_FROM'));
    expect(floors).toEqual([]);
    if (FITTED_WHOLE.has(name)) return;
    expect(source).toContain('COLUMN_FROM');
    expect(source).toContain('<NarrowLine');
  });
});
