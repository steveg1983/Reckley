import { toDecimal } from './decimal';
/**
 * WHICH WAY ROUND A NEW ACCOUNT'S OPENING BALANCE IS (owner, 3 Dec 2026).
 *
 * Money owed is a negative balance everywhere in the app. The add-account
 * form used to leave the sign to the person: a loan typed as 60000 was saved
 * as money held, and nothing said so. Car finance made that easy to do, and
 * the payoff note then never appeared.
 *
 * A loan can run either way ("I could set up a loan account that is me
 * loaning money to someone else"), so the form asks, and the amount is typed
 * without a sign: the answer decides it. A liability is by its name money
 * owed, so it is not asked. Every other type keeps its signed field: a card
 * can be in credit and a current account overdrawn.
 */

export type OwedDirection = 'owe' | 'owed';

/** The type whose direction is asked: it can honestly be either. */
export const asksOwedDirection = (type: unknown): boolean => type === 'loan';

/** The types whose amount is typed without a sign, the direction deciding it. */
export const takesUnsignedAmount = (type: unknown): boolean => type === 'loan' || type === 'liability';

/** A typed amount with any sign taken off, for a field that takes none. */
export const withoutSign = (typed: string): string => typed.replace(/^\s*[-+]\s*/, '');

/**
 * The balance to store. For a type that takes an unsigned amount the
 * direction decides the sign; for every other type the figure is kept as typed.
 */
export function signedOpeningBalance(type: unknown, direction: OwedDirection, amount: number): number {
  if (!takesUnsignedAmount(type)) return amount;
  const size = Math.abs(amount);
  if (size === 0) return 0;
  return asksOwedDirection(type) && direction === 'owed' ? size : -size;
}

/** The balance field's label for the type and direction. */
export function openingBalanceLabel(type: unknown, direction: OwedDirection): string {
  if (!takesUnsignedAmount(type)) return 'Opening balance';
  return asksOwedDirection(type) && direction === 'owed' ? 'Amount you are owed' : 'Amount you owe';
}

/** Which way round a stored balance is. Zero is read as owed by you: a loan's ordinary case. */
export const directionOfBalance = (amount: number): OwedDirection => (amount > 0 ? 'owed' : 'owe');

const sideWords = (amount: number, money: (amount: number) => string): string =>
  amount > 0 ? `${money(amount)} you are owed` : `${money(-amount)} you owe`;

/**
 * What changing an existing account's direction does, said before it is saved
 * (owner, 3 Dec 2026): the opening balance changes side, so the account's
 * balance moves by the two added together. Null when no side changes.
 */
export function owedFlipWords(
  before: number,
  after: number,
  money: (amount: number) => string,
): string | null {
  if (before === 0 || after === 0 || before > 0 === after > 0) return null;
  const moved = toDecimal(after).minus(toDecimal(before)).abs().toNumber();
  return `This changes the opening balance from ${sideWords(before, money)} to ${sideWords(after, money)}. The account's balance will move by ${money(moved)}.`;
}

/** What changing an opening balance does to the account, said before it is saved. Null for no change. */
export function openingMoveWords(
  before: number,
  after: number,
  money: (amount: number) => string,
): string | null {
  const moved = toDecimal(after).minus(toDecimal(before));
  if (moved.isZero()) return null;
  return `Saving this moves the account's balance ${moved.greaterThan(0) ? 'up' : 'down'} by ${money(moved.abs().toNumber())}.`;
}
