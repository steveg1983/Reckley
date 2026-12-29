import type {
  ExpectedPlanItem,
  ExpectedPlanItemDraft,
  ExpectedSay,
  ExpectedSayKind,
  ExpectedSayTarget,
} from '../../types/index.js';
import { isExpectedRepeat } from '../../utils/expectedRepeatValues.js';

/**
 * WHAT IS EXPECTED, AS A STORED ROW (owner, 2 Dec 2026): the one reading of
 * an `expected_items` or `expected_item_says` row, shared by every engine that
 * hands one back in the table's own shape (the cloud's PostgREST answer, the
 * local core's JSON, a backup file's row) so the three cannot read one row two
 * ways.
 *
 * A row that cannot be read is dropped rather than guessed at, the dismissals'
 * rule: an expected item invented from a half-read row would move a forecast
 * by money nobody said was coming.
 */

type Row = Record<string, unknown>;

const DAY = /^\d{4}-\d{2}-\d{2}$/;

const text = (value: unknown): string | null => (typeof value === 'string' ? value : null);

const day = (value: unknown): string | null => {
  const raw = text(value);
  return raw !== null && DAY.test(raw.slice(0, 10)) ? raw.slice(0, 10) : null;
};

/** Pennies as a safe positive integer, from a number or the text a bigint can arrive as. */
const pennies = (value: unknown): number | null => {
  const parsed = typeof value === 'number' ? value : typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : NaN;
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null;
};

/** A figure a write may carry: whole pennies above zero. */
const isPennies = (value: number | null): boolean => value !== null && Number.isSafeInteger(value) && value > 0;

const when = (value: unknown): Date | undefined => {
  const raw = text(value);
  if (raw === null) return undefined;
  const parsed = new Date(raw);
  return Number.isNaN(parsed.getTime()) ? undefined : parsed;
};

const direction = (value: unknown): 'in' | 'out' | null => (value === 'in' || value === 'out' ? value : null);

const sayKind = (value: unknown): ExpectedSayKind | null =>
  value === 'skip' || value === 'amount' || value === 'keep' ? value : null;

export function expectedItemFromRow(row: Row): ExpectedPlanItem | null {
  const id = text(row.id);
  const accountId = text(row.account_id);
  const description = text(row.description);
  const amountMinor = pennies(row.amount_minor);
  const moves = direction(row.direction);
  const firstDate = day(row.first_date);
  const repeats = row.repeats;
  if (!id || !accountId || description === null || amountMinor === null || !moves || !firstDate || !isExpectedRepeat(repeats)) {
    return null;
  }
  return {
    id,
    accountId,
    counterpartAccountId: text(row.counterpart_account_id),
    description,
    amountMinor,
    counterpartAmountMinor: pennies(row.counterpart_amount_minor),
    direction: moves,
    categoryId: text(row.category_id),
    firstDate,
    repeats,
    endsOn: day(row.ends_on),
    createdAt: when(row.created_at),
    updatedAt: when(row.updated_at),
  };
}

/** The columns a draft (or part of one) writes, in the table's own names. */
export function expectedItemColumns(draft: Partial<ExpectedPlanItemDraft>): Row {
  const row: Row = {};
  if (draft.accountId !== undefined) row.account_id = draft.accountId;
  if (draft.counterpartAccountId !== undefined) row.counterpart_account_id = draft.counterpartAccountId;
  if (draft.description !== undefined) row.description = draft.description;
  if (draft.amountMinor !== undefined) row.amount_minor = draft.amountMinor;
  if (draft.counterpartAmountMinor !== undefined) row.counterpart_amount_minor = draft.counterpartAmountMinor;
  if (draft.direction !== undefined) row.direction = draft.direction;
  if (draft.categoryId !== undefined) row.category_id = draft.categoryId;
  if (draft.firstDate !== undefined) row.first_date = draft.firstDate;
  if (draft.repeats !== undefined) row.repeats = draft.repeats;
  if (draft.endsOn !== undefined) row.ends_on = draft.endsOn;
  return row;
}

export function expectedSayFromRow(row: Row): ExpectedSay | null {
  const id = text(row.id);
  const accountId = text(row.account_id);
  const occurrenceDate = day(row.occurrence_date);
  const say = sayKind(row.say);
  const patternSubject = text(row.pattern_subject);
  const expectedItemId = text(row.expected_item_id);
  if (!id || !accountId || !occurrenceDate || !say || (patternSubject === null) === (expectedItemId === null)) {
    return null;
  }
  const amountMinor = say === 'amount' ? pennies(row.amount_minor) : null;
  if (say === 'amount' && amountMinor === null) return null;
  return {
    id,
    accountId,
    patternSubject,
    expectedItemId,
    occurrenceDate,
    say,
    amountMinor,
    counterpartAmountMinor: say === 'amount' ? pennies(row.counterpart_amount_minor) : null,
    createdAt: when(row.created_at),
    updatedAt: when(row.updated_at),
  };
}

/**
 * The columns a say writes. The other side's figure is named only when the
 * caller spoke of it (null clears one), so a say about anything but a transfer
 * between currencies never mentions a column it has nothing to put in.
 */
export function expectedSayColumns(
  target: ExpectedSayTarget,
  say: ExpectedSayKind,
  amountMinor: number | null,
  counterpartAmountMinor?: number | null
): Row {
  return {
    account_id: target.accountId,
    pattern_subject: target.patternSubject,
    expected_item_id: target.expectedItemId,
    occurrence_date: target.occurrenceDate,
    say,
    amount_minor: say === 'amount' ? amountMinor : null,
    ...(counterpartAmountMinor === undefined
      ? {}
      : { counterpart_amount_minor: say === 'amount' ? counterpartAmountMinor : null }),
  };
}

/**
 * What every engine refuses before it writes a say, in the same words: the
 * store's CHECKs refuse the same things, this says them in a sentence.
 */
export function expectedSayRefusal(
  target: ExpectedSayTarget,
  say: ExpectedSayKind,
  amountMinor: number | null,
  counterpartAmountMinor?: number | null
): string | null {
  if ((target.patternSubject === null) === (target.expectedItemId === null)) {
    return 'A say must be about either a regular payment or an item you made, not both.';
  }
  if (say === 'amount' && !isPennies(amountMinor)) return 'Enter an amount above zero.';
  if (counterpartAmountMinor != null) {
    if (say !== 'amount' || target.expectedItemId === null) {
      return 'Only a changed amount on a transfer you made has a figure for the other account.';
    }
    if (!isPennies(counterpartAmountMinor)) return 'Enter an amount above zero.';
  }
  return null;
}

/** The same for an item, before it is written. */
export function expectedItemRefusal(item: ExpectedPlanItemDraft): string | null {
  if (item.description.trim() === '') return 'Enter a description.';
  if (!isPennies(item.amountMinor)) return 'Enter an amount above zero.';
  if (item.counterpartAmountMinor != null) {
    if (item.counterpartAccountId === null) return 'Only a transfer has a figure for another account.';
    if (!isPennies(item.counterpartAmountMinor)) return 'Enter an amount above zero.';
  }
  if (item.counterpartAccountId !== null && item.counterpartAccountId === item.accountId) {
    return 'A transfer needs two different accounts.';
  }
  if (item.endsOn !== null && item.endsOn < item.firstDate) return 'The end date is before the first date.';
  if (item.repeats === 'none' && item.endsOn !== null) return 'An item that does not repeat has no end date.';
  return null;
}
