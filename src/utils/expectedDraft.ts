import { parseMoneyInput, toDecimal } from './decimal';
import { isAfterToday, todayIsoDay } from './futureDate';
import type { ExpectedPlanItemDraft, ExpectedRepeat } from '../types';

/**
 * "THE DATE DECIDES" (owner, 2 Dec 2026).
 *
 * The add forms (Quick Add under the register, and Add Transaction) used to
 * refuse a date after today. Now a date after today turns the form into an
 * expected item's form, and it says so BEFORE anything is saved, in the
 * owner's words. Saving then stores an expected item, never a transaction:
 * "A prediction is never a transaction."
 *
 * Only the two add forms. Editing an existing real transaction to a date
 * after today is still refused (utils/futureDate), and so is every other
 * writer: the importers, the connector, a reconcile adjustment, holdings.
 */

/** Said under the date the moment it is after today. */
export const EXPECTED_DATE_NOTE = 'This is after today, so it will be saved as expected, not as a transaction.';

/** Whether a form's date makes what it saves an expected item. */
export const dateMakesExpected = (date: string, today: string = todayIsoDay()): boolean => isAfterToday(date, today);

/** A typed amount as pennies, a positive magnitude, or null when it is not one. */
export function penniesFromInput(raw: string): number | null {
  const parsed = parseMoneyInput(raw);
  if (parsed === null) return null;
  const pennies = toDecimal(parsed).abs().times(100).toDecimalPlaces(0);
  if (pennies.isZero() || !pennies.isFinite()) return null;
  const value = pennies.toNumber();
  return Number.isSafeInteger(value) ? value : null;
}

export interface ExpectedFormFields {
  accountId: string;
  /** The other account, for an expected transfer; empty for a payment. */
  counterpartAccountId: string;
  description: string;
  amount: string;
  type: 'income' | 'expense' | 'transfer';
  categoryId: string;
  date: string;
  repeats: ExpectedRepeat;
  /** YYYY-MM-DD, or empty for no end. */
  endsOn: string;
}

export type ExpectedDraftResult =
  | { ok: true; draft: ExpectedPlanItemDraft }
  | { ok: false; field: 'account' | 'description' | 'amount' | 'category' | 'ends'; message: string };

/**
 * What an add form's fields save as an expected item, or the field at fault
 * and why. A transfer goes OUT of the form's account and into the other one,
 * as the form's own transfer does.
 */
export function expectedDraftFrom(fields: ExpectedFormFields): ExpectedDraftResult {
  if (!fields.accountId) return { ok: false, field: 'account', message: 'Choose the account.' };
  const description = fields.description.trim();
  if (!description) return { ok: false, field: 'description', message: 'Please enter a description' };
  const amountMinor = penniesFromInput(fields.amount);
  if (amountMinor === null) return { ok: false, field: 'amount', message: 'Please enter an amount' };
  const isTransfer = fields.type === 'transfer';
  if (isTransfer && !fields.counterpartAccountId) {
    return { ok: false, field: 'category', message: 'Please choose the account to transfer to' };
  }
  if (isTransfer && fields.counterpartAccountId === fields.accountId) {
    return { ok: false, field: 'category', message: 'A transfer needs two different accounts.' };
  }
  const repeats = fields.repeats;
  const endsOn = repeats === 'none' || fields.endsOn === '' ? null : fields.endsOn;
  if (endsOn !== null && endsOn < fields.date) {
    return { ok: false, field: 'ends', message: 'The end date is before the first date.' };
  }
  return {
    ok: true,
    draft: {
      accountId: fields.accountId,
      counterpartAccountId: isTransfer ? fields.counterpartAccountId : null,
      description,
      amountMinor,
      direction: fields.type === 'income' ? 'in' : 'out',
      categoryId: isTransfer || fields.categoryId === '' ? null : fields.categoryId,
      firstDate: fields.date,
      repeats,
      endsOn,
    },
  };
}
