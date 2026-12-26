import { execFileSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';

describe('canvg is not built', () => {
  it('because nothing draws an SVG into a PDF through it', () => {
    const callers = execFileSync('git', ['ls-files', 'src'], { encoding: 'utf8' })
      .split('\n')
      .filter((file) => /\.tsx?$/.test(file) && !file.includes('.test.') && !file.endsWith('canvgNotBuilt.ts'));
    const found = execFileSync('grep', ['-lE', 'addSvgAsImage|from .canvg', '/dev/null', ...callers, 'src/lib/canvgNotBuilt.ts'], { encoding: 'utf8' });
    expect(found.trim()).toBe('src/lib/canvgNotBuilt.ts');
  });

  it('says so if it is ever reached', async () => {
    await expect(import('./canvgNotBuilt')).rejects.toThrow(/canvg alias/);
  });
});
