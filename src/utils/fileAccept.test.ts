import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fileAccept } from './fileAccept';

const touch = (matches: boolean) =>
  vi.spyOn(window, 'matchMedia').mockImplementation(query => ({ ...new EventTarget(), matches, media: query }) as MediaQueryList);

describe('fileAccept', () => {
  afterEach(() => { vi.restoreAllMocks(); });

  it('gives a computer the extensions alone', () => {
    touch(false);
    expect(fileAccept('.csv,.ofx')).toBe('.csv,.ofx');
  });

  it('asks a phone for any file as well, or it greys out the ones it does not know', () => {
    touch(true);
    expect(fileAccept('.csv,.ofx')).toBe('.csv,.ofx,application/octet-stream');
  });

  it('is asked wherever a file an iPhone does not know is chosen', () => {
    const wrong = readdirSync('src', { recursive: true, encoding: 'utf8' })
      .filter(file => file.endsWith('.tsx') && !file.includes('test'))
      .filter(file => /accept="[^"]*\.(ofx|qfx|qif|mny)/.test(readFileSync(join('src', file), 'utf8')));
    expect(wrong).toEqual([]);
  });
});
