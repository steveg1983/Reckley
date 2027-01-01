import { Decimal } from './decimal';

/**
 * An amount as a bank's file writes it (CSV, QIF and OFX all read through
 * here).
 *
 * ── THREE ANSWERS, AND NEVER A THROW ────────────────────────────────────────
 * `new Decimal('abc')` throws, and until 1 Jan 2027 that one cell stopped the
 * whole file: the CSV preview said "4 of 5 rows will be imported", and the
 * import then wrote none of them. A row that cannot be read is one row.
 *
 * ── A COMMA IS NOT ALWAYS A THOUSAND ────────────────────────────────────────
 * Every reader used to delete commas, so a European "12,50" arrived as 1,250.
 * A comma with one or two digits after it can only be a decimal point, because
 * a thousands comma is always followed by three.
 *
 * ⚠️ For FILES only. In a box somebody is typing in, "1,25" is what is left of
 * "1,250" after one press of backspace, so `parseMoneyInput` must not do this.
 */
export type StatementAmount =
  | { kind: 'amount'; value: number }
  /** An empty cell, or the dash some banks print for "nothing here". */
  | { kind: 'blank' }
  | { kind: 'unreadable' };

/** What a row is told when its amount is `unreadable`. */
export const AMOUNT_NOT_A_NUMBER = 'The amount is not a number';

export function readStatementAmount(cell: string): StatementAmount {
  const text = cell
    .replace(/[\u2212\u2012\u2013\u2014]/g, '-')
    .replace(/[£$€¥'\u2019\s]/g, '');
  if (/^-*$/.test(text)) return { kind: 'blank' };

  // "-5.00", "5.00-", "(5.00)" and "(-5.00)" are all money out.
  const negative = /^[-(]/.test(text) || /[-)]$/.test(text);
  const digits = text.replace(/^[-+(]+/, '').replace(/[-)]+$/, '');

  const plain = /^(\d+|\d{1,3}(\.\d{3})+),\d{1,2}$/.test(digits)
    ? digits.replace(/\./g, '').replace(',', '.')
    : digits;
  // A full stop before a comma is neither way of writing a number.
  if (/\..*,/.test(plain)) return { kind: 'unreadable' };

  const number = plain.replace(/,/g, '');
  if (!/^(\d+\.?\d*|\.\d+)$/.test(number)) return { kind: 'unreadable' };

  const size = new Decimal(number).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
  return { kind: 'amount', value: negative && !size.isZero() ? size.negated().toNumber() : size.toNumber() };
}
