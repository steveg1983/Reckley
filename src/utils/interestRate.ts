/**
 * AN ACCOUNT'S INTEREST RATE, AS TYPED AND AS SHOWN (owner's roadmap, 1 Dec
 * 2026: "Loans: interest rate, payoff projection").
 *
 * A percentage a year: 4.5 is 4.5%. Stored to four decimal places and bounded
 * 0 to 100 by the database (migration 20261203150000) and by the local file;
 * this is the same rule at the keyboard, so a slip is caught in words before
 * it becomes a refused save.
 *
 * Blank is "not said", which is null and never zero: 0 is a real rate.
 *
 * No arithmetic happens here. The rate is read as text and checked as text,
 * so a figure such as 4.35 is never nudged by a float on its way to storage.
 */

/** The account types a rate is asked for: money owed, and not a card. */
export function carriesInterestRate(type: unknown): boolean {
  return type === 'loan' || type === 'mortgage' || type === 'liability';
}

export type InterestRateInput =
  | { ok: true; rate: number | null }
  | { ok: false; reason: string };

const RATE_SHAPE = /^\d{1,3}(\.\d{0,4})?$/;

/** What was typed in the rate field, as a rate, "not said", or the reason it is neither. */
export function parseInterestRateInput(raw: string): InterestRateInput {
  const typed = raw.trim().replace(/%$/, '').trim();
  if (typed === '') return { ok: true, rate: null };
  if (!/^\d*\.?\d*$/.test(typed) || typed === '.') {
    return { ok: false, reason: 'Enter the interest rate as a number, such as 4.5.' };
  }
  const shaped = typed.startsWith('.') ? `0${typed}` : typed;
  if (!RATE_SHAPE.test(shaped)) {
    return /\.\d{5,}$/.test(shaped)
      ? { ok: false, reason: 'An interest rate can have up to four decimal places.' }
      : { ok: false, reason: 'An interest rate is between 0 and 100.' };
  }
  const rate = Number(shaped);
  if (!(rate >= 0 && rate <= 100)) return { ok: false, reason: 'An interest rate is between 0 and 100.' };
  return { ok: true, rate };
}

/** The stored rate as the field shows it: no trailing zeros, blank when not said. */
export function interestRateForField(rate: number | null | undefined): string {
  return rate === null || rate === undefined || !Number.isFinite(rate) ? '' : String(rate);
}

/** "4.5%" for a sentence. */
export function interestRateLabel(rate: number): string {
  return `${String(rate)}%`;
}
