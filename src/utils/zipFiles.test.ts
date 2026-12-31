import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Blob as NodeBlob } from 'node:buffer';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { zipFiles } from './zipFiles';

/** Read back by Python's own zip reader, which knows nothing of this writer. */
describe('zipFiles', () => {
  // jsdom's blobs cannot be read; Node's can, as a browser's can.
  beforeAll(() => vi.stubGlobal('Blob', NodeBlob));
  afterAll(() => vi.unstubAllGlobals());

  it('writes a zip another program can open, with every byte and name', async () => {
    const bytes = Uint8Array.from({ length: 70_000 }, (_, index) => (index * 31) % 256);
    const date = new Date(2026, 10, 3, 9, 30);
    const zip = await zipFiles([
      { name: '2026-11-03 Café, receipt.pdf', blob: new Blob(['%PDF invented']), date },
      { name: 'photo.jpg', blob: new Blob([bytes]), date },
      { name: 'photo.jpg', blob: new Blob(['second']), date }
    ]);

    const folder = mkdtempSync(join(tmpdir(), 'zip-'));
    try {
      const file = join(folder, 'all.zip');
      writeFileSync(file, new Uint8Array(await zip.arrayBuffer()));
      // `python3 -m zipfile` checks each CRC as it extracts.
      execFileSync('python3', ['-I', '-m', 'zipfile', '-e', file, join(folder, 'out')]);
      expect(readdirSync(join(folder, 'out')).map(name => name.normalize('NFC')).sort()).toEqual([
        '2026-11-03 Café, receipt.pdf', 'photo (2).jpg', 'photo.jpg'
      ]);
      expect(new Uint8Array(readFileSync(join(folder, 'out', 'photo.jpg')))).toEqual(bytes);
      expect(readFileSync(join(folder, 'out', 'photo (2).jpg'), 'utf8')).toBe('second');
    } finally {
      rmSync(folder, { recursive: true });
    }
  });
});
