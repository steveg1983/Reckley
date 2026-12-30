import { execFileSync, spawnSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';
import { XMLParser } from './xmlParserNotBuilt';

describe('the XML parser is not built', () => {
  it('because only the reader of protected Access databases asks for it', () => {
    const inLibrary = execFileSync('grep', ['-rl', 'fast-xml-parser', 'node_modules/mdb-reader/lib/browser'], { encoding: 'utf8' });
    expect(inLibrary.trim()).toBe('node_modules/mdb-reader/lib/browser/codec-handler/handlers/office/agile/EncryptionDescriptor.js');
    // git grep answers 1 when it finds nothing, which is the answer wanted.
    const inApp = spawnSync('git', ['grep', '-lE', "from ['\"]fast-xml-parser", '--', 'src', 'api'], { encoding: 'utf8' });
    expect([inApp.status, inApp.stdout]).toEqual([1, '']);
  });

  it('can be made, as the library does on loading, and says so when used', () => {
    expect(() => new XMLParser().parse()).toThrow(/fast-xml-parser alias/);
  });
});
