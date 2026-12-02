/**
 * A statement row dated after today is LEFT OUT of an import, and it pairs
 * with nothing (owner, 1 to 2 Dec 2026).
 *
 * A transaction records money that has moved, so none may be dated after
 * today (utils/futureDate). A file that carries such a row is describing
 * something that has not happened yet, and writing it would move today's
 * balance by it. So each of the three statement importers (CSV, OFX, QIF)
 * leaves the row out and lists it, apart from the rows left out as already
 * held, because the two are left out for different reasons and a person
 * reading the list must be able to tell which.
 *
 * It must also take no part in duplicate pairing. Pairing is one to one across
 * the whole file (utils/statementDuplicates), so a future row that matched a
 * held row would CLAIM it, and the real statement row beside it would then
 * import as new: the future row would be left out twice over and the duplicate
 * written. So the future rows are taken out before the pairing runs, and the
 * pairing's answer is mapped back to the file's own positions.
 *
 * This is a separate file, not a change to statementDuplicates, because that
 * rule is ported to the desktop edition's Rust core and held to it by the
 * admission specs; this filter is a decision about the importers around it.
 */
import {
  findStatementDuplicates,
  type HeldTransactionRow,
  type IncomingStatementRow,
  type StatementDuplicateMatch,
  type StatementDuplicateResult,
} from './statementDuplicates';
import { isAfterToday, todayIsoDay } from './futureDate';

export interface DatedStatementDuplicateResult extends StatementDuplicateResult {
  /** Positions in `incoming`, in file order, of the rows dated after today. */
  afterToday: number[];
}

/**
 * {@link findStatementDuplicates} over the rows dated today or earlier, with
 * every index still pointing into the whole `incoming` list, plus the rows it
 * left out for being dated after `today`.
 */
export function findStatementDuplicatesUpToToday(
  incoming: readonly IncomingStatementRow[],
  heldRows: readonly HeldTransactionRow[],
  accountId: string,
  today: string = todayIsoDay()
): DatedStatementDuplicateResult {
  const afterToday: number[] = [];
  const pairable: number[] = [];
  incoming.forEach((row, index) => {
    (isAfterToday(row.date, today) ? afterToday : pairable).push(index);
  });
  const found = findStatementDuplicates(pairable.map(index => incoming[index]), heldRows, accountId);
  const inFile = (match: StatementDuplicateMatch): StatementDuplicateMatch => ({
    ...match,
    incomingIndex: pairable[match.incomingIndex],
  });
  return {
    certain: found.certain.map(inFile),
    close: found.close.map(inFile),
    possible: found.possible.map(inFile),
    afterToday,
  };
}
