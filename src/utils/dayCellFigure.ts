import { toDecimal } from './decimal';

/**
 * An amount short enough for one day of a month on a phone, where a cell is
 * about 50 pixels wide and £1,234.56 was cut off part way: 12, 1.2k, 14k,
 * 1.04m. No currency symbol, because the exact figures above the month carry
 * it, and no sign, because the cell says which way the money went. Under a
 * pound keeps its pence, so a payment never reads as nothing.
 */
export function dayCellFigure(amount: number): string {
  const size = toDecimal(amount).abs();
  if (size.lessThan(1)) return size.isZero() ? '0' : size.toFixed(2);
  const whole = size.toDecimalPlaces(0);
  if (whole.lessThan(1_000)) return whole.toString();
  const thousands = size.dividedBy(1_000).toDecimalPlaces(whole.lessThan(10_000) ? 1 : 0);
  if (thousands.lessThan(1_000)) return `${thousands.toString()}k`;
  return `${size.dividedBy(1_000_000).toDecimalPlaces(2).toString()}m`;
}
