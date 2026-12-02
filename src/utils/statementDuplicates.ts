/**
 * "Is this statement row already in the register?" The one answer the three
 * statement-file importers (OFX, QIF, CSV) share.
 *
 * WHY ONE ANSWER
 * --------------
 * The three importers used to ask the question three ways: OFX by the bank's
 * id or by amount and date within three days, all of it offered for review;
 * CSV by the same money within a day, decided outright; QIF by the same day,
 * the same amount AND the payee's words, compared against every account's
 * rows at once. The same statement exported in two formats could be imported
 * twice in one and once in the other. The owner ruled on 2 Dec 2026 that there
 * is one rule, and this file is it.
 *
 * WHY DESCRIPTION IS NEVER A GATE
 * -------------------------------
 * The OFX importer once asked only `existing.notes?.includes(\`FITID: …\`)`.
 * FITID is the bank's own per-transaction id and it IS the right answer, but
 * only when BOTH sides carry one, and the only rows that carry one are rows
 * that importer wrote. A row from the bank feed, the MS Money import, a QIF or
 * a person's hand has no FITID, so every one of those was imported twice.
 *
 * Description cannot rescue it. The two sides of a real pair look like this
 * (shapes, not anyone's actual statement):
 *
 *     already held                    | in the file
 *     --------------------------------+--------------------------------------
 *     Sweep Transfer from account 5566| Sweep Transfer from account 55667788
 *     Direct Debit - STREAMCO         | Direct Debit - STREAMCO  0011002233
 *     Nadia                           | Immediate Faster Payment (Online) to…
 *
 * Held descriptions get truncated by whatever wrote them, and users rename
 * payees to something they will recognise a year later ("Nadia"). Requiring
 * the two to agree, or even to be similar, misses most true duplicates. So the
 * words only ever decide WHICH pairing is taken, never WHETHER there is one.
 *
 * The register's own duplicate sweep (utils/duplicateSweep) hit the same wall
 * and keeps its own, more cautious rule, because it DELETES; here the
 * consequence is only "not added", and the person sees every row it applies to.
 *
 * THE RULE (owner, 2 Dec 2026)
 * ----------------------------
 * A file row is compared only with rows already held IN THE SAME ACCOUNT.
 * The same amount on the same day in a different account is a different
 * transaction, and a file with no known destination pairs with nothing.
 *
 *   certain   The bank's own id (FITID) on both sides. Proof: left out, and
 *             never overridable, because the bank itself names the identity.
 *   close     The same amount to the exact penny, dates 0 or 1 calendar day
 *             apart, whatever the words say. A duplicate: left out, and listed
 *             so the person can see what was left out and why.
 *   possible  The same amount to the exact penny, dates 2 or 3 calendar days
 *             apart. Not decided silently: shown BEFORE the import, beside the
 *             held row it resembles, left out unless the person chooses to
 *             import it. Feeds post on the settlement date while a hand-entered
 *             or Money-sourced row carries the transaction date, which is how
 *             one payment comes to sit two or three days from itself; three is
 *             what `findFeedOverlap` settled on for the same reason.
 *
 * PAIRED ACROSS THE WHOLE FILE, NEAREST DATE FIRST
 * ------------------------------------------------
 * Matching is strictly one to one: a held row explains at most one file row,
 * and a file row is explained by at most one held row. Two £20 withdrawals on
 * one day are a real thing; if the register holds one and the file carries
 * two, exactly one is matched and the other imports, so the count of matched
 * rows can never exceed the count of held rows that could account for them.
 *
 * And the pairing is decided across the whole file, not a row at a time. A
 * row-at-a-time pairing went wrong twice on one real statement (the CSV
 * importer's history, 11 Sep 2026): a £2 charge listed first claimed the held
 * £2 parking of the day before, so the parking line itself imported as new;
 * and of five £10 payments on one day against three held, the three matched
 * were simply the first three in the file, not the three whose payees the
 * register named. So every same-day pair is taken first, then every pair one
 * day apart, then two, then three; within one of those passes the pairs whose
 * wording agrees best are taken first, ties going to file order and then
 * register order, so a rerun of the same file gives the same answer.
 */
import { toDecimal } from './decimal';
import { toDateMs } from './dateBoundary';
import { formatCount } from './localeFormat';

/** Dates this many calendar days apart, or fewer, are a `close` match. */
export const CLOSE_MATCH_DAYS = 1;

/** Dates more than {@link CLOSE_MATCH_DAYS} and up to this many apart are `possible`. */
export const POSSIBLE_MATCH_DAYS = 3;

const MS_PER_DAY = 86_400_000;

/** How the match was made. 'fitid' is proof; 'amount-and-date' is evidence. */
export type StatementMatchBasis = 'fitid' | 'amount-and-date';

/** A row arriving from the file. Identified by its position in the list. */
export interface IncomingStatementRow {
  date: Date | string | number | null | undefined;
  amount: number;
  description: string;
  /**
   * The file's FITID for this row, or null for a format that carries none
   * (QIF, CSV).
   */
  fitId: string | null;
}

/** A transaction the register already holds. */
export interface HeldTransactionRow {
  id: string;
  accountId: string;
  date: Date | string | number | null | undefined;
  amount: number;
  description: string;
  notes?: string;
  /** Carried through only so the review list can say where the row came from. */
  cleared?: boolean;
}

export interface StatementDuplicateMatch {
  /** Index into the `incoming` array: the file row that is already held. */
  incomingIndex: number;
  /** The file's id for that row, when it has one. */
  fitId: string | null;
  /** The held row it matches. */
  heldId: string;
  heldDescription: string;
  heldDate: Date;
  heldAmount: number;
  heldCleared: boolean;
  basis: StatementMatchBasis;
  /** Whole calendar days between the two dates (0 = same day). */
  dayGap: number;
  /** 0 to 1 token overlap of the two descriptions. Display only. */
  descriptionSimilarity: number;
  /** 0 to 1, see {@link wordingAffinity}. What decided this pairing over another. */
  wordingAffinity: number;
}

export interface StatementDuplicateResult {
  /** Proven: the bank's own id on both sides. */
  certain: StatementDuplicateMatch[];
  /** Same account, exact amount, 0 or 1 day apart. A duplicate. */
  close: StatementDuplicateMatch[];
  /** Same account, exact amount, 2 or 3 days apart. For the person to decide. */
  possible: StatementDuplicateMatch[];
}

/**
 * The FITID the OFX importer once wrote into a transaction's notes, or null.
 *
 * `notes` is the only place a running app can read one back from: the boot
 * query does not fetch `bank_reference` or the feed's
 * `external_transaction_id`. Anchored to a line start and terminated by
 * whitespace or end-of-line, so `FITID: 123` cannot match a row whose id is
 * `1234`.
 */
export function readFitId(notes: string | null | undefined): string | null {
  if (!notes) return null;
  const match = /(?:^|\n)FITID:[ \t]*(\S+)[ \t]*(?:\r?$)/m.exec(notes);
  return match ? match[1] : null;
}

/**
 * Exact pence: Decimal in, integer out. No float arithmetic on money.
 *
 * Exported because the register's own sweep (utils/duplicateSweep) needs "the
 * same money" to mean bit-for-bit the same thing it means here: two modules
 * each rounding their own way is how £10.005 becomes a duplicate in one tool
 * and not the other.
 */
export const exactPence = (amount: number): number =>
  toDecimal(amount).times(100).round().toNumber();

/** Midnight UTC of the row's calendar day, or NaN when the date is unusable. */
const dayOf = (value: Date | string | number | null | undefined): number => {
  const ms = toDateMs(value);
  if (!Number.isFinite(ms)) return Number.NaN;
  return Math.floor(ms / MS_PER_DAY) * MS_PER_DAY;
};

/** Alphanumeric word tokens, upper-cased; short noise words dropped. */
const tokens = (text: string): Set<string> =>
  new Set(
    text
      .toUpperCase()
      .split(/[^A-Z0-9]+/)
      .filter(token => token.length > 2)
  );

/** Jaccard overlap of the two token sets: 1 identical, 0 nothing in common. */
export function descriptionSimilarity(a: string, b: string): number {
  const left = tokens(a);
  const right = tokens(b);
  if (left.size === 0 || right.size === 0) return 0;
  let shared = 0;
  for (const token of left) if (right.has(token)) shared++;
  return shared / (left.size + right.size - shared);
}

/**
 * How much a file line and a held row SOUND like the same payment: the key
 * that orders the pairings within one pass, never a verdict.
 *
 * Token overlap alone reads a held "MORGAN ASHBY" as no closer to the line
 * "ASHBY M & R , winter fair , VIA MOBILE" than to a stranger's line (shapes,
 * not anyone's actual statement), because the file line
 * carries words the register never had. A person pairs them by the surname, so
 * the share of the held row's words found whole in the file line counts as
 * well, and the better of the two measures is the key.
 */
export function wordingAffinity(fileLine: string, heldDescription: string): number {
  const held = tokens(heldDescription);
  if (held.size === 0) return descriptionSimilarity(fileLine, heldDescription);
  const line = tokens(fileLine);
  let found = 0;
  for (const word of held) if (line.has(word)) found++;
  return Math.max(descriptionSimilarity(fileLine, heldDescription), found / held.size);
}

interface HeldCandidate {
  row: HeldTransactionRow;
  day: number;
}

/** Append into a bucketed index without re-reading it twice. */
function push<T>(index: Map<string, T[]>, key: string, entry: T): void {
  const list = index.get(key);
  if (list) list.push(entry);
  else index.set(key, [entry]);
}

function toMatch(
  incomingIndex: number,
  incoming: IncomingStatementRow,
  held: HeldTransactionRow,
  basis: StatementMatchBasis,
  dayGap: number
): StatementDuplicateMatch {
  return {
    incomingIndex,
    fitId: incoming.fitId,
    heldId: held.id,
    heldDescription: held.description,
    heldDate: new Date(toDateMs(held.date)),
    heldAmount: held.amount,
    heldCleared: held.cleared === true,
    basis,
    dayGap,
    descriptionSimilarity: descriptionSimilarity(incoming.description, held.description),
    wordingAffinity: wordingAffinity(incoming.description, held.description),
  };
}

const byIncomingIndex = (a: StatementDuplicateMatch, b: StatementDuplicateMatch): number =>
  a.incomingIndex - b.incomingIndex;

/**
 * Which rows of an incoming statement the register already holds, under the
 * rule in this file's header.
 *
 * `heldRows` may be the whole register; only rows in `accountId` are ever
 * considered. An empty `accountId` matches nothing: an import with no
 * destination has no register to compare against.
 *
 * Neither input is mutated, and nothing is decided here: each importer chooses
 * what to do with each tier. Every tier is listed in file order.
 */
export function findStatementDuplicates(
  incoming: readonly IncomingStatementRow[],
  heldRows: readonly HeldTransactionRow[],
  accountId: string
): StatementDuplicateResult {
  const certain: StatementDuplicateMatch[] = [];
  const close: StatementDuplicateMatch[] = [];
  const possible: StatementDuplicateMatch[] = [];
  if (!accountId) return { certain, close, possible };

  const byFitId = new Map<string, HeldTransactionRow[]>();
  const byAmount = new Map<string, HeldCandidate[]>();

  for (const row of heldRows) {
    if (row.accountId !== accountId) continue;
    const heldFitId = readFitId(row.notes);
    if (heldFitId !== null) push(byFitId, heldFitId, row);
    const day = dayOf(row.date);
    // A row whose date cannot be read is a duplicate of nothing: it has no
    // position on the calendar to compare, and guessing one would pair it with
    // whatever happened to share its amount.
    if (Number.isFinite(day)) push(byAmount, String(exactPence(row.amount)), { row, day });
  }

  /** Held ids already accounted for. Each may explain at most one file row. */
  const claimed = new Set<string>();
  /** File rows already explained. */
  const matched = new Set<number>();

  // ── The bank's own id, on both sides ──────────────────────────────────────
  // First, so a FITID pair can never be broken up by the weaker rule below.
  for (let index = 0; index < incoming.length; index++) {
    const row = incoming[index];
    if (row.fitId === null) continue;
    const held = (byFitId.get(row.fitId) ?? []).find(candidate => !claimed.has(candidate.id));
    if (!held) continue;
    claimed.add(held.id);
    matched.add(index);
    const gap = Math.round(Math.abs(dayOf(row.date) - dayOf(held.date)) / MS_PER_DAY);
    certain.push(toMatch(index, row, held, 'fitid', Number.isFinite(gap) ? gap : 0));
  }

  const incomingDays = incoming.map(row => dayOf(row.date));

  // ── Same account, exact pence, one day-gap at a time ──────────────────────
  for (let gap = 0; gap <= POSSIBLE_MATCH_DAYS; gap++) {
    const candidates: Array<{ index: number; held: HeldTransactionRow; affinity: number; order: number }> = [];
    let order = 0;
    for (let index = 0; index < incoming.length; index++) {
      if (matched.has(index)) continue;
      const day = incomingDays[index];
      if (!Number.isFinite(day)) continue;
      const row = incoming[index];
      for (const candidate of byAmount.get(String(exactPence(row.amount))) ?? []) {
        if (claimed.has(candidate.row.id)) continue;
        if (Math.round(Math.abs(candidate.day - day) / MS_PER_DAY) !== gap) continue;
        candidates.push({
          index,
          held: candidate.row,
          affinity: wordingAffinity(row.description, candidate.row.description),
          // File order then register order, because the loops run that way.
          order: order++,
        });
      }
    }

    // Best wording first; ties by file order, then register order. Two scores
    // are equal exactly when their ratios are: each is one correctly rounded
    // division of two small word counts, so equal ratios (1/2, 2/4) give one
    // double and unequal ones cannot collide. The Rust port compares the same
    // counts by cross-multiplying (admission/text.rs, Score), the same order.
    candidates.sort((a, b) => b.affinity - a.affinity || a.order - b.order);
    const tier = gap <= CLOSE_MATCH_DAYS ? close : possible;
    for (const candidate of candidates) {
      if (matched.has(candidate.index) || claimed.has(candidate.held.id)) continue;
      matched.add(candidate.index);
      claimed.add(candidate.held.id);
      tier.push(toMatch(candidate.index, incoming[candidate.index], candidate.held, 'amount-and-date', gap));
    }
  }

  close.sort(byIncomingIndex);
  possible.sort(byIncomingIndex);
  return { certain, close, possible };
}

/**
 * The one sentence every importer shows against a `possible` row, so the three
 * cannot drift into three wordings of one rule.
 */
export function possibleDuplicateSentence(dayGap: number): string {
  return `Possibly already in this account: the same amount, ${formatCount(dayGap)} days apart. Left out unless you choose to import it.`;
}
