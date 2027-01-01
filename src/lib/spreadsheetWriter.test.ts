import { describe, expect, it } from 'vitest';
import * as full from 'xlsx';
import * as small from 'xlsx/dist/xlsx.mini.min.js';

/**
 * Both Excel exports ship SheetJS's small build. This holds it to writing what
 * the full library writes, part by part, for everything those exports use.
 */
type Writer = typeof full;

const workbook = (writer: Writer): Record<string, string> => {
  const book = writer.utils.book_new();
  const listed = writer.utils.json_to_sheet([
    { Date: '2024-03-01', Description: 'Café & "Crème" <£5> 日本', Amount: -12.5, Cleared: true },
    { Date: '2024-03-02', Description: '=SUM(A1)', Amount: 1234567.89, Cleared: false },
  ]);
  writer.utils.sheet_add_json(listed, [{ Category: 'Food', Total: 0.1 }], { origin: 'A8' });
  listed['!cols'] = [{ wch: 12 }, { wch: 40 }];
  listed['!autofilter'] = { ref: 'A1:D3' };
  writer.utils.book_append_sheet(book, listed, 'Transactions');
  writer.utils.book_append_sheet(book, writer.utils.aoa_to_sheet([['Budget', 'Left'], ['Food', -3.25], [null, 0]]), 'Budgets');
  const bytes: ArrayBuffer = writer.write(book, { type: 'array', bookType: 'xlsx' });
  // The parts as they lie in the file, before anything reads meaning into them.
  const parts = full.CFB.read(new Uint8Array(bytes), { type: 'array' });
  return Object.fromEntries(parts.FullPaths.map((name, index) =>
    [name, new TextDecoder().decode(Uint8Array.from(parts.FileIndex[index].content ?? []))]));
};

describe('the small spreadsheet writer', () => {
  it('writes the same workbook as the full library', () => {
    const made = workbook(small);
    expect(made['Root Entry/xl/worksheets/sheet1.xml']).toContain('<autoFilter ref="A1:D3"/>');
    expect(made).toEqual(workbook(full));
  });
});
