import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

/**
 * A link with `download` on it, jsPDF's `save` and SheetJS's `writeFile` all do
 * nothing in the iPhone app, and none of them says so. Every file goes through
 * `utils/saveFile`, which knows where it is and whether the file was kept.
 */
const SAVES_BY_ITSELF = /\.download\s*=[^=]|setAttribute\('download'|\bpdf\.save\(|\bXLSX\.writeFile\(/;

describe('files are given to a person in one place', () => {
  it('is utils/saveFile', () => {
    const files = execFileSync('git', ['ls-files', 'src/*.ts', 'src/*.tsx'], { encoding: 'utf8' })
      .split('\n')
      .filter(file => file && !file.includes('.test.'));
    expect(files.length).toBeGreaterThan(500);
    expect(files.filter(file => SAVES_BY_ITSELF.test(readFileSync(file, 'utf8')))).toEqual(['src/utils/saveFile.ts']);
  });
});
