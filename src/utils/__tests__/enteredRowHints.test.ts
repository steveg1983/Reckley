/**
 * The pairing rule behind the review surface's "this may be the payment you
 * entered from an expected item" (owner, 3 Dec 2026), and the two truth
 * conditions only the data layer can settle: the review row is the bank's,
 * and the entered row is not (an adopted one already is).
 *
 * Every payee, account and figure here is invented.
 */

import { describe, it, expect } from 'vitest';
import {
  confirmEnteredRowHints,
  findEnteredRowCandidates,
  idsToAsk,
  type HintRow,
} from '../enteredRowHints';
import { EXPECTED_ENTRY_ADOPTION_DAYS } from '../../services/banking/importedRowAdoption';

const day = (iso: string): Date => new Date(`${iso}T12:00:00`);

/** A bank row that has just arrived and not been reviewed. */
const bankRow = (id: string, rest: Partial<HintRow> = {}): HintRow => ({
  id,
  accountId: 'acc-current',
  date: day('2026-11-10'),
  amount: -42.5,
  description: 'HOLLYBANK WATER 0091',
  category: 'cat-water',
  type: 'expense',
  needsReview: true,
  origin: null,
  ...rest,
});

/** A row the person entered from an expected item, already filed. */
const enteredRow = (id: string, rest: Partial<HintRow> = {}): HintRow => ({
  id,
  accountId: 'acc-current',
  date: day('2026-11-08'),
  amount: -42.5,
  description: 'Hollybank Water',
  category: 'cat-water',
  type: 'expense',
  needsReview: false,
  origin: 'expected',
  ...rest,
});

const pairs = (rows: HintRow[]): Record<string, string[]> =>
  Object.fromEntries(
    [...findEnteredRowCandidates(rows)].map(([reviewId, list]) => [reviewId, list.map(c => c.entered.id)])
  );

describe('findEnteredRowCandidates: who pairs', () => {
  it('pairs a review row with an entered row of the same money, two days apart', () => {
    expect(pairs([bankRow('bank'), enteredRow('entered')])).toEqual({ bank: ['entered'] });
  });

  it('reports how far apart and on what grounds', () => {
    const [candidate] = findEnteredRowCandidates([bankRow('bank'), enteredRow('entered')]).get('bank') ?? [];
    expect(candidate).toMatchObject({ days: 2, sameMoney: true });
  });

  it('reaches as far as the feed’s own adoption does, either way, and no further', () => {
    expect(EXPECTED_ENTRY_ADOPTION_DAYS).toBe(5);
    expect(pairs([bankRow('bank'), enteredRow('before', { date: day('2026-11-05') })])).toEqual({ bank: ['before'] });
    expect(pairs([bankRow('bank'), enteredRow('after', { date: day('2026-11-15') })])).toEqual({ bank: ['after'] });
    expect(pairs([bankRow('bank'), enteredRow('too-early', { date: day('2026-11-04') })])).toEqual({});
    expect(pairs([bankRow('bank'), enteredRow('too-late', { date: day('2026-11-16') })])).toEqual({});
  });

  it('counts calendar days, across a month end', () => {
    expect(pairs([
      bankRow('bank', { date: day('2026-12-02') }),
      enteredRow('entered', { date: day('2026-11-27') }),
    ])).toEqual({ bank: ['entered'] });
  });

  it('pairs at another amount when the payee wording is the same: the "about" figure', () => {
    const rows = [
      bankRow('bank', { amount: -47.12, description: 'HOLLYBANK WATER 0091' }),
      enteredRow('entered', { amount: -45, description: 'Hollybank Water 7723' }),
    ];
    const [candidate] = findEnteredRowCandidates(rows).get('bank') ?? [];
    expect(candidate).toMatchObject({ sameMoney: false });
  });

  it('does not pair other money AND other words: an unrelated payment that week', () => {
    expect(pairs([
      bankRow('bank', { amount: -3.2, description: 'CORNER CAFE' }),
      enteredRow('entered'),
    ])).toEqual({});
  });

  it('compares money exactly, to the penny', () => {
    expect(pairs([
      bankRow('bank', { amount: -42.51, description: 'SOMEONE ELSE' }),
      enteredRow('entered'),
    ])).toEqual({});
  });

  it('never pairs across accounts', () => {
    expect(pairs([bankRow('bank'), enteredRow('entered', { accountId: 'acc-card' })])).toEqual({});
  });

  it('never pairs money in with money out, even at the same figure and words', () => {
    expect(pairs([bankRow('bank', { amount: 42.5, type: 'income' }), enteredRow('entered')])).toEqual({});
  });

  it('pairs money in with money in', () => {
    expect(pairs([
      bankRow('bank', { amount: 1250, type: 'income', description: 'ORCHARD LTD SALARY' }),
      enteredRow('entered', { amount: 1250, type: 'income', description: 'Salary' }),
    ])).toEqual({ bank: ['entered'] });
  });

  it('asks only of rows awaiting review', () => {
    expect(pairs([bankRow('bank', { needsReview: false }), enteredRow('entered')])).toEqual({});
  });

  it('treats an unfiled row as awaiting review, as the register does', () => {
    expect(pairs([bankRow('bank', { needsReview: false, category: '' }), enteredRow('entered')]))
      .toEqual({ bank: ['entered'] });
  });

  it('never hints on a row that was itself entered from an expected item', () => {
    // An entered row the feed adopted is the bank's row now, and may be in
    // review; it is not a second copy of anything.
    expect(pairs([enteredRow('adopted', { needsReview: true }), enteredRow('other')])).toEqual({});
  });

  it('only rows entered from an expected item are candidates', () => {
    expect(pairs([bankRow('bank'), enteredRow('typed', { origin: 'typed' })])).toEqual({});
    expect(pairs([bankRow('bank'), enteredRow('unknown', { origin: null })])).toEqual({});
    expect(pairs([bankRow('bank'), enteredRow('no-origin', { origin: undefined })])).toEqual({});
  });

  it('ignores a zero row, which has no direction', () => {
    expect(pairs([bankRow('bank', { amount: 0 }), enteredRow('entered', { amount: 0 })])).toEqual({});
  });

  it('pairs an entered transfer leg too: the feed holds those to three days', () => {
    expect(pairs([
      bankRow('bank', { type: 'transfer', category: 'transfer-out' }),
      enteredRow('entered', { type: 'transfer', category: 'transfer-out', date: day('2026-11-06') }),
    ])).toEqual({ bank: ['entered'] });
  });

  it('names every candidate, nearest day first, the same money before the same words', () => {
    const rows = [
      bankRow('bank'),
      enteredRow('far', { date: day('2026-11-14') }),
      enteredRow('near-words', { date: day('2026-11-11'), amount: -40 }),
      enteredRow('near-money', { date: day('2026-11-09'), description: 'Something else' }),
    ];
    expect(pairs(rows)).toEqual({ bank: ['near-money', 'near-words', 'far'] });
  });

  it('names one entered row on every bank row it may be', () => {
    const rows = [
      bankRow('bank-1', { date: day('2026-11-09') }),
      bankRow('bank-2', { date: day('2026-11-11') }),
      enteredRow('entered', { date: day('2026-11-10') }),
    ];
    expect(pairs(rows)).toEqual({ 'bank-1': ['entered'], 'bank-2': ['entered'] });
  });

  it('finds nothing in a ledger with no entered rows', () => {
    expect(pairs([bankRow('bank'), bankRow('bank-2')])).toEqual({});
  });
});

describe('idsToAsk', () => {
  it('lists every row in every pair once, sorted, so the question has one spelling', () => {
    const candidates = findEnteredRowCandidates([
      bankRow('bank-b', { date: day('2026-11-09') }),
      bankRow('bank-a', { date: day('2026-11-11') }),
      enteredRow('entered', { date: day('2026-11-10') }),
    ]);
    expect(idsToAsk(candidates)).toEqual(['bank-a', 'bank-b', 'entered']);
  });

  it('asks nothing when nothing pairs', () => {
    expect(idsToAsk(findEnteredRowCandidates([bankRow('bank')]))).toEqual([]);
  });
});

describe('confirmEnteredRowHints: the truth only the data layer knows', () => {
  const candidates = findEnteredRowCandidates([
    bankRow('bank'),
    enteredRow('entered-a', { date: day('2026-11-09') }),
    enteredRow('entered-b', { date: day('2026-11-12') }),
  ]);
  const names = (fed: string[]): Record<string, string[]> =>
    Object.fromEntries(
      [...confirmEnteredRowHints(candidates, new Set(fed))].map(([id, list]) => [id, list.map(c => c.entered.id)])
    );

  it('hints when the review row is the bank’s and the entered rows are not', () => {
    expect(names(['bank'])).toEqual({ bank: ['entered-a', 'entered-b'] });
  });

  it('says nothing when the review row was not delivered by a bank (typed, or from a file)', () => {
    expect(names([])).toEqual({});
    expect(names(['entered-a'])).toEqual({});
  });

  it('leaves out an entered row the feed already adopted: it is the bank’s row, not a second copy', () => {
    expect(names(['bank', 'entered-a'])).toEqual({ bank: ['entered-b'] });
  });

  it('says nothing once every candidate has been adopted', () => {
    expect(names(['bank', 'entered-a', 'entered-b'])).toEqual({});
  });
});
