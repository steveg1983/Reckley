/**
 * A bank row in review that may be a payment the person already entered from
 * an expected item (owner, 3 Dec 2026: "Lets do it").
 *
 * "Enter it now" writes an ordinary row whose origin is `expected`. When the
 * bank later delivers the same payment, the feed adopts the entered row only
 * when the match is clear (services/banking/importedRowAdoption: the same
 * pence, within {@link EXPECTED_ENTRY_ADOPTION_DAYS} days, one each way).
 * Anything else comes in as an ordinary new row for review, and the person can
 * end up with the payment twice. This names the entered row the review row
 * may be. It is a hint: nothing is merged, deleted or changed.
 *
 * ── THE PAIRING RULE, IN MEMORY ─────────────────────────────────────────────
 *
 * A REVIEW ROW is a row awaiting review (`isAwaitingReview`) whose origin is
 * not `expected` and whose amount is not zero.
 *
 * An ENTERED ROW is a row whose origin is `expected`, other than the review
 * row itself.
 *
 * They PAIR when all of these hold:
 *
 *  1. the same account;
 *  2. the same direction: both money out, or both money in;
 *  3. their days are at most {@link EXPECTED_ENTRY_ADOPTION_DAYS} apart, either
 *     way: the reach the feed's own adoption uses for an entered row;
 *  4. the same money to the penny, OR the same payee wording
 *     (`normalisePayeeKey`, not empty) at any amount.
 *
 * Rule 4 is what keeps the hint to rows the feed could have doubted. The same
 * pence within the reach is refused adoption when there is more than one
 * reading (two entered rows near one bank row, or two bank rows near one
 * entered row), when the entered row is a transfer leg (the feed holds those
 * to ±3 days), or when the bank's row arrived before the row was entered. A
 * different amount is never adopted at all, and the entered amount is often
 * the expected item's "about" figure, so the wording arm catches the bank's
 * real figure the way the expected-items selector meets an occurrence by its
 * wording at any amount. Neither arm reaches a row with other money AND other
 * words, so an unrelated payment in the same week is not hinted at.
 *
 * Every pair is kept: an entered row near two bank rows is named on both, and
 * a bank row near two entered rows names both, nearest day first, the same
 * money before the same words.
 *
 * ── WHAT MEMORY CANNOT KNOW ─────────────────────────────────────────────────
 *
 * Whether the review row IS the bank's, and whether the entered row has
 * already been adopted (then it is the bank's row and there is no second
 * copy). Both are `transactions.external_transaction_id`, which is not a boot
 * column. So the pairs here are only CANDIDATES: {@link idsToAsk} lists the
 * rows to ask the data layer about, and {@link confirmEnteredRowHints} keeps a
 * pair only where the review row is bank-fed and the entered row is not.
 */
import { EXPECTED_ENTRY_ADOPTION_DAYS } from '../services/banking/importedRowAdoption';
import { toDecimal } from './decimal';
import { dayOf } from './dayKey';
import { normalisePayeeKey } from './recurringDetection';
import { isAwaitingReview, type ReviewableRow } from './transactionReview';
import type { Transaction } from '../types';

/** Enough of a transaction to pair it. */
export type HintRow = ReviewableRow & Pick<Transaction, 'id' | 'accountId' | 'date' | 'amount' | 'description' | 'origin'>;

/** One entered row a review row may be, and how near it is. */
export interface EnteredRowCandidate<R extends HintRow> {
  entered: R;
  /** Whole days between the two, either way. */
  days: number;
  /** The same money to the penny (otherwise the same payee wording). */
  sameMoney: boolean;
}

const DAY_MS = 86_400_000;

const dayNumber = (date: Date | string): number => {
  const [year, month, day] = dayOf(date).split('-').map(Number);
  return Date.UTC(year, month - 1, day) / DAY_MS;
};

const direction = (amount: number): number => toDecimal(amount).comparedTo(0);

const isEnteredRow = (row: HintRow): boolean => row.origin === 'expected';

const isReviewRow = (row: HintRow): boolean =>
  row.origin !== 'expected' && direction(row.amount) !== 0 && isAwaitingReview(row);

/**
 * Every review row with at least one entered row it may be, keyed by the
 * review row's id, candidates nearest first.
 */
export function findEnteredRowCandidates<R extends HintRow>(
  rows: readonly R[]
): Map<string, EnteredRowCandidate<R>[]> {
  const entered = rows.filter(isEnteredRow);
  const found = new Map<string, EnteredRowCandidate<R>[]>();
  if (entered.length === 0) return found;

  for (const review of rows) {
    if (!isReviewRow(review)) continue;
    const reviewDay = dayNumber(review.date);
    const reviewMoney = toDecimal(review.amount).toDecimalPlaces(2);
    const reviewWording = normalisePayeeKey(review.description);
    const candidates: EnteredRowCandidate<R>[] = [];
    for (const row of entered) {
      if (row.id === review.id) continue;
      if (row.accountId !== review.accountId) continue;
      if (direction(row.amount) !== direction(review.amount)) continue;
      const days = Math.abs(dayNumber(row.date) - reviewDay);
      if (days > EXPECTED_ENTRY_ADOPTION_DAYS) continue;
      const sameMoney = toDecimal(row.amount).toDecimalPlaces(2).equals(reviewMoney);
      const sameWords = reviewWording !== '' && normalisePayeeKey(row.description) === reviewWording;
      if (!sameMoney && !sameWords) continue;
      candidates.push({ entered: row, days, sameMoney });
    }
    if (candidates.length === 0) continue;
    candidates.sort((a, b) => a.days - b.days || Number(b.sameMoney) - Number(a.sameMoney));
    found.set(review.id, candidates);
  }
  return found;
}

/** The rows whose bank provenance decides the hints: every row in every pair, once, sorted. */
export function idsToAsk<R extends HintRow>(
  candidates: ReadonlyMap<string, readonly EnteredRowCandidate<R>[]>
): string[] {
  const ids = new Set<string>();
  for (const [reviewId, list] of candidates) {
    ids.add(reviewId);
    for (const candidate of list) ids.add(candidate.entered.id);
  }
  return [...ids].sort();
}

/**
 * The hints that are true: a review row the bank delivered, and only the
 * entered rows the bank has NOT (an adopted one is the bank's row already,
 * not a second copy). A review row left with none is dropped.
 */
export function confirmEnteredRowHints<R extends HintRow>(
  candidates: ReadonlyMap<string, readonly EnteredRowCandidate<R>[]>,
  bankFedIds: ReadonlySet<string>
): Map<string, EnteredRowCandidate<R>[]> {
  const confirmed = new Map<string, EnteredRowCandidate<R>[]>();
  for (const [reviewId, list] of candidates) {
    if (!bankFedIds.has(reviewId)) continue;
    const unadopted = list.filter(candidate => !bankFedIds.has(candidate.entered.id));
    if (unadopted.length > 0) confirmed.set(reviewId, unadopted);
  }
  return confirmed;
}
