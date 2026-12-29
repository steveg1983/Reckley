import { toDecimal } from './decimal';
import { FUTURE_DATE_MESSAGE, isAfterToday, transactionDayOf } from './futureDate';
import { penniesFromInput } from './expectedDraft';
import { patternSubjectOf, type ExpectedItem } from './expectedItems';
import { sayTargetOf } from './expectedSay';
import { transferCategoryIdFor } from './transferRepoint';
import { buildFxRecord, deriveRate } from './fx';
import type { Category, Transaction } from '../types';

/**
 * "ENTER IT NOW" (owner, 2 Dec 2026): one expected occurrence that has
 * happened, written as the real transaction it is.
 *
 * A prediction is never a transaction, so nothing here turns the occurrence
 * into one. It writes a NEW real row through the ordinary writer, unticked,
 * and the row remembers the occurrence it came from (`origin: 'expected'`).
 * The selector then counts that occurrence as met by that row, whatever the
 * row's date or amount, so it leaves every surface (utils/expectedItems).
 *
 * ── ONLY ONE THAT IS DUE OR PAST ───────────────────────────────────────────
 * Offered on an occurrence dated today or earlier: due, late, or dropped and
 * put back. Never on one after today, and that is a rule here, not a hidden
 * button: {@link planEntry} refuses it whatever a screen asks. The date may
 * be moved to any day up to today, never after (utils/futureDate).
 *
 * ── A TRANSFER IS BOTH SIDES, LINKED ───────────────────────────────────────
 * An expected transfer enters as a real transfer between the two accounts:
 * two ordinary rows, each in its own account and filed under the other
 * account's To/From category, then linked by `linkTransferPair`. That is the
 * app's existing two-sided route (the Add Transaction form's, for a transfer
 * across currencies), chosen over the one-call counterpart route because both
 * rows must remember the occurrence, and only the ordinary writer carries
 * that. Both, or neither: a failure unwinds what came before it.
 *
 * ── ACROSS CURRENCIES, BOTH FIGURES ARE ASKED FOR ─────────────────────────
 * One figure cannot be both sides, so the form asks what moved in each
 * account and both are written as given, with the rate they come to on both
 * rows (`metadata.fx`), as every other transfer between currencies records it.
 */

export type EntryField = 'date' | 'amount' | 'otherAmount';

export type EntryPlan =
  | { ok: true; rows: Array<Omit<Transaction, 'id'>> }
  | { ok: false; field: EntryField | 'general'; message: string };

/** Whether the occurrence may be entered on `today`: due or past, and not skipped or dropped. */
export function canEnterNow(item: ExpectedItem, today: string): boolean {
  if (item.date > today) return false;
  if (item.state === 'upcoming' || item.state === 'dropped') return false;
  if (item.say?.say === 'skip') return false;
  return sayTargetOf(item) !== null;
}

/** What the form starts with: the occurrence's date, and its figure (the "about" figure for a varying one). */
export function entryDefaults(item: ExpectedItem): { date: string; amount: string; otherAmount: string } {
  return {
    date: item.date,
    amount: toDecimal(item.amount).abs().toFixed(2),
    otherAmount: item.counterpartAmount == null ? '' : toDecimal(item.counterpartAmount).toFixed(2),
  };
}

export interface EntryInput {
  item: ExpectedItem;
  /** The day the row is dated, YYYY-MM-DD. */
  date: string;
  /** The amount as typed, a positive figure. */
  amount: string;
  /**
   * What moved in the other account, as typed: given only for a transfer
   * between accounts in different currencies.
   */
  otherAmount?: string;
  /** The person's local day, YYYY-MM-DD. */
  today: string;
  categories: readonly Category[];
}

/**
 * The row (or, for a transfer, the two rows) "Enter it now" writes, or the
 * field at fault and why. Writes nothing.
 */
export function planEntry({ item, date, amount, otherAmount, today, categories }: EntryInput): EntryPlan {
  if (!canEnterNow(item, today)) {
    return { ok: false, field: 'general', message: 'Only an expected item due today or earlier can be entered.' };
  }
  const target = sayTargetOf(item);
  if (target === null) {
    return { ok: false, field: 'general', message: 'This expected item cannot be entered.' };
  }
  if (transactionDayOf(date) !== date) {
    return { ok: false, field: 'date', message: 'Enter a date.' };
  }
  if (isAfterToday(date, today)) {
    return { ok: false, field: 'date', message: FUTURE_DATE_MESSAGE };
  }
  const pennies = penniesFromInput(amount);
  if (pennies === null) {
    return { ok: false, field: 'amount', message: 'Enter an amount above zero.' };
  }
  const magnitude = toDecimal(pennies).dividedBy(100).toDecimalPlaces(2);
  const signed = (item.direction === 'out' ? magnitude.negated() : magnitude).plus(0).toNumber();
  const day = new Date(date);

  const origin = {
    origin: 'expected' as const,
    originExpectedItemId: target.expectedItemId,
    originPatternSubject: target.patternSubject,
    originOccurrenceDate: target.occurrenceDate,
  };

  if (item.kind !== 'transfer' || item.counterpartAccountId === null) {
    return {
      ok: true,
      rows: [{
        description: item.label,
        amount: signed,
        type: item.direction === 'in' ? 'income' : 'expense',
        category: item.categoryId ?? '',
        accountId: item.accountId,
        date: day,
        cleared: false,
        ...origin,
      }],
    };
  }

  const other = item.counterpartAccountId;
  let otherSigned = toDecimal(signed).negated().plus(0).toNumber();
  let conversion: Pick<Transaction, 'metadata'> = {};
  if (otherAmount !== undefined) {
    const otherPennies = penniesFromInput(otherAmount);
    if (otherPennies === null) {
      return { ok: false, field: 'otherAmount', message: 'Enter what moved in the other account, above zero.' };
    }
    const otherMagnitude = toDecimal(otherPennies).dividedBy(100).toDecimalPlaces(2);
    otherSigned = (item.direction === 'out' ? otherMagnitude : otherMagnitude.negated()).toNumber();
    // Units arriving per one unit leaving, whichever side this was entered from.
    const rate = item.direction === 'out' ? deriveRate(magnitude, otherMagnitude) : deriveRate(otherMagnitude, magnitude);
    if (rate.ok) conversion = { metadata: { fx: buildFxRecord(rate.value, 'manual', day) } };
  }
  // The other side remembers the occurrence in ITS account: a hand-made item
  // by the same id, a pattern by its other leg's subject when there is one.
  const otherSubject = target.patternSubject === null
    ? null
    : item.counterpartPatternKey
      ? patternSubjectOf(item.counterpartPatternKey, other)
      : null;
  const otherOrigin = target.expectedItemId === null && otherSubject === null
    ? { origin: null, originExpectedItemId: null, originPatternSubject: null, originOccurrenceDate: null }
    : { ...origin, originPatternSubject: otherSubject };

  return {
    ok: true,
    rows: [
      {
        description: item.label,
        amount: signed,
        type: 'transfer',
        category: transferCategoryIdFor(categories, other, signed),
        accountId: item.accountId,
        transferAccountId: other,
        date: day,
        cleared: false,
        ...conversion,
        ...origin,
      },
      {
        description: item.label,
        amount: otherSigned,
        type: 'transfer',
        category: transferCategoryIdFor(categories, item.accountId, otherSigned),
        accountId: other,
        transferAccountId: item.accountId,
        date: day,
        cleared: false,
        ...conversion,
        ...otherOrigin,
      },
    ],
  };
}

export interface EntryWriters {
  addTransaction: (transaction: Omit<Transaction, 'id'>) => Promise<Transaction>;
  linkTransferPair: (idA: string, idB: string) => Promise<unknown>;
  /**
   * Called only to take back a row this function wrote a moment ago and
   * could not finish, so always for good: never into the Trash.
   */
  deleteTransaction: (id: string, options?: { forGood?: boolean }) => Promise<unknown>;
}

/**
 * Write a plan: one row, or two rows and their link. All of it or none of it:
 * a failure removes what this call had already written, then rethrows.
 */
export async function writeEntry(rows: ReadonlyArray<Omit<Transaction, 'id'>>, writers: EntryWriters): Promise<Transaction[]> {
  const written: Transaction[] = [];
  try {
    for (const row of rows) {
      written.push(await writers.addTransaction(row));
    }
    if (written.length === 2) {
      await writers.linkTransferPair(written[0].id, written[1].id);
    }
    return written;
  } catch (error) {
    for (const row of [...written].reverse()) {
      try {
        await writers.deleteTransaction(row.id, { forGood: true });
      } catch {
        // The first failure is the one reported; a row that would not go is
        // left for the person to see in its register.
      }
    }
    throw error;
  }
}
