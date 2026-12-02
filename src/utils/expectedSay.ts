import { patternSubjectOf, type ExpectedItem } from './expectedItems';
import type { ExpectedSayTarget } from '../types';

/**
 * The owner's say about one occurrence, read off the occurrence (owner, 2 Dec
 * 2026): which occurrence a say is about, and what a screen says beside one
 * the owner has spoken about. Shared by the register's Expected list and the
 * Forecast tab, so the two say it in the same words.
 */

/** Which occurrence a say is about, or null when the occurrence names nothing to say it of. */
export function sayTargetOf(item: ExpectedItem): ExpectedSayTarget | null {
  if (item.source === 'hand' && item.itemId !== null) {
    return { accountId: item.accountId, patternSubject: null, expectedItemId: item.itemId, occurrenceDate: item.date };
  }
  if (item.source === 'pattern' && item.patternKey !== null) {
    return {
      accountId: item.accountId,
      patternSubject: patternSubjectOf(item.patternKey, item.accountId),
      expectedItemId: null,
      occurrenceDate: item.date,
    };
  }
  return null;
}

/** Why an occurrence is not what its item says, if the owner said so. */
export function sayNote(item: ExpectedItem, money: (amount: number) => string): string | null {
  if (!item.say) return null;
  if (item.say.say === 'amount' && item.changedFrom !== null) return `Changed from ${money(item.changedFrom)}`;
  if (item.say.say === 'keep') return 'Put back';
  if (item.say.say === 'skip') return 'Skipped this time';
  return null;
}
