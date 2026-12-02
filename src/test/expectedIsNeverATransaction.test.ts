/**
 * A PREDICTION IS NEVER A TRANSACTION (owner, 1-2 Dec 2026).
 *
 * What is expected is derived, at read time, from rows the user already has
 * and verdicts the user already gave. The day one of these modules reaches for
 * a way to WRITE (to enter an expected payment "for" the user, to tick one, to
 * file one) is the day a forecast starts changing the ledger it is a forecast
 * of. "Enter it now" is a later slice by ruling, and when it comes it will be
 * a deliberate act of the user's in a component of its own, not a side effect
 * of drawing the list.
 *
 * So this reads the source of the selector, the calculator, the shared
 * definition of "confirmed", the hook and the register's list, and fails if
 * any of them names the data seam or a writing verb, or takes anything but
 * reading fields from the app context.
 */

import fs from 'node:fs';
import path from 'node:path';
import { describe, it, expect } from 'vitest';

const SRC = path.resolve(__dirname, '..');

const GUARDED = [
  'utils/expectedItems.ts',
  'utils/balanceForecast.ts',
  'utils/confirmedRecurring.ts',
  'utils/expectedRepeat.ts',
  'utils/expectedSay.ts',
  'hooks/useExpectedItems.ts',
  'components/forecast/ExpectedItemsList.tsx',
] as const;

/** The data seam and the cloud: none of them is a reader's business here. */
const SEAMS = /from\s+['"](@data|@service|[^'"]*services\/[^'"]*|[^'"]*supabase[^'"]*)['"]/;

/**
 * A writing verb on something the ledger holds, as the app context and the
 * data seam spell them: addTransaction, setTransactionsCleared,
 * createTransferCounterpart, linkTransferPair. (Day arithmetic such as
 * addDays is not a write, which is why the noun is part of the pattern.)
 */
const WRITE_VERB = /\b(add|update|delete|remove|set|create|link|unlink|bulk|mark|clear|restore|archive|save|insert|upsert)(Transaction|Transfer|Account|Split|Categor|Cleared|Reconcil|Archived|Ledger|Holding|Dismissal|Suggestion)\w*/;

/** What the hook may take from the app context: rows and verdicts, read. */
const READING_FIELDS = new Set([
  'transactions',
  'suggestionDismissals',
  'suggestionDismissalsStatus',
  'refreshSuggestionDismissals',
  // The stored half of what is expected (owner, 2 Dec 2026), READ: the hook
  // asks for it and never writes it. The says are written by the list's own
  // owner (components/forecast/ExpectedItemControls), never by a reader.
  'expectedPlans',
  'expectedPlansStatus',
  'refreshExpectedPlans',
]);

/** Comments state the rule in words a regex would take for a breach. */
const code = (file: string): string =>
  fs.readFileSync(path.join(SRC, file), 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^\s*\/\/.*$/gm, '');

describe('what is expected never writes the ledger', () => {
  it('the guard is not vacuous: it recognises a write when it sees one', () => {
    expect(WRITE_VERB.test('await updateTransaction(id, changes)')).toBe(true);
    expect(WRITE_VERB.test('setTransactionsCleared([id], true)')).toBe(true);
    expect(SEAMS.test("import { dataPort } from '@data';")).toBe(true);
    expect(WRITE_VERB.test('createTransferCounterpart(row)')).toBe(true);
    expect(WRITE_VERB.test('const confirmedKeys = new Set(keys)')).toBe(false);
    expect(WRITE_VERB.test('addDays(today, 30)')).toBe(false);
  });

  for (const file of GUARDED) {
    it(`${file} names no data seam and no writing verb`, () => {
      const source = code(file);
      expect(source).not.toMatch(SEAMS);
      expect(source.match(WRITE_VERB)?.[0] ?? null).toBeNull();
    });
  }

  it('the hook takes only reading fields from the app context', () => {
    const source = code('hooks/useExpectedItems.ts');
    const destructured = /const\s*\{([^}]*)\}\s*=\s*useApp\(\)/.exec(source);
    expect(destructured).not.toBeNull();
    const fields = (destructured?.[1] ?? '').split(',').map(field => field.trim()).filter(Boolean);
    expect(fields.length).toBeGreaterThan(0);
    for (const field of fields) expect(READING_FIELDS.has(field)).toBe(true);
  });

  it('the selector and the calculator are pure: no React, no context', () => {
    for (const file of ['utils/expectedItems.ts', 'utils/balanceForecast.ts', 'utils/confirmedRecurring.ts']) {
      const source = code(file);
      expect(source).not.toMatch(/from\s+['"]react['"]/);
      expect(source).not.toMatch(/contexts\//);
    }
  });
});
