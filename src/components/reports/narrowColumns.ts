/**
 * A report's table on a phone: the name and the ONE figure the report is
 * about, with everything else on a small line beneath whichever it describes.
 *
 * Before this (31 Dec 2026) the tables scrolled sideways, and the figure is
 * always the last column: on a phone, Net worth opened with its balances off
 * the right-hand edge and nothing to say they were there.
 *
 * `md` is for a table of four columns or fewer, `lg` for a wider one, which
 * does not fit an upright tablet either.
 */
export type NarrowUntil = 'md' | 'lg';

/** A column that is drawn only where there is room for it. */
export const COLUMN_FROM: Readonly<Record<NarrowUntil, string>> = {
  md: 'hidden md:table-cell',
  lg: 'hidden lg:table-cell',
};

/**
 * For the cell that holds a row's name. A name with no spaces in it, such as
 * "Telephone/Broadband/Sky", cannot wrap: it widened the table, and every
 * figure lost its last digits off the edge of a phone (2 Jan 2027). Not from
 * `lg` up, where a full set of columns would squeeze ordinary names apart.
 */
export const NAME_WRAPS = 'max-lg:[overflow-wrap:anywhere]';
