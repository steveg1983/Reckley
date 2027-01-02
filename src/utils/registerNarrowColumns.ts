import { DATE_TEXT_COMFORT_PX, TABLE_CELL_INSET_PX } from './registerDateColumn';

/**
 * How the register shares out a window barely wide enough for its table: an
 * iPad on its side, or a laptop window drawn in.
 *
 * At full width the columns are set for the widest thing they could ever
 * hold, and Description, which takes what is left, has plenty. Between 1024
 * and 1280px that left it its floor of 180px: names were cut short beside an
 * empty Tags column and money columns half full of air. So here the money
 * columns are as wide as this account's own figures, and Tags waits until a
 * payment in the account has one. No figure is ever cut to make the room.
 */
export const NARROW_REGISTER_QUERY = '(min-width: 1024px) and (max-width: 1279.98px)';

/** Category's width here: a share of the table, so Description gets the larger half. */
export const NARROW_CATEGORY_WIDTH = 'min(250px, 22%)';

/** Room for the longest money heading, "Payment", with its sort arrow. */
const MONEY_HEADING_PX = 104;

/**
 * Inter at 14px and weight 600, the bold the highlighted row wears, rounded
 * up. A digit is 9.4 at its widest; every other mark but a separator (a sign,
 * a currency's symbol or letters) is counted at 11, the widest of them.
 */
const DIGIT_PX = 9.5;
const SEPARATOR_PX = 5;
const SYMBOL_PX = 11;

const textWidth = (text: string): number =>
  [...text].reduce((sum, mark) => sum + (/\d/.test(mark) ? DIGIT_PX : /[.,\s]/.test(mark) ? SEPARATOR_PX : SYMBOL_PX), 0);

/** A money column just wide enough for the longest of these figures, as printed. */
export function moneyColumnWidth(figures: readonly string[]): number {
  const widest = figures.reduce((width, figure) => Math.max(width, textWidth(figure)), 0);
  return Math.max(MONEY_HEADING_PX, Math.ceil(widest + TABLE_CELL_INSET_PX + DATE_TEXT_COMFORT_PX));
}

/** The two ends of a run of amounts: between them they print the longest figure. */
export function extremes(amounts: Iterable<number>): [number, number] {
  let low = 0;
  let high = 0;
  for (const amount of amounts) {
    if (amount < low) low = amount;
    if (amount > high) high = amount;
  }
  return [low, high];
}
