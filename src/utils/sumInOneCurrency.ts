import { toDecimal, type DecimalInstance } from './decimal.js';

/** The sum in one currency, or the currencies that have no rate to add them with. */
export function sumInOneCurrency(
  amounts: ReadonlyArray<{ currency: string; amount: DecimalInstance }>,
  rateOf: (currency: string) => DecimalInstance | null
): { total: DecimalInstance; missing: string[] } {
  let total = toDecimal(0);
  const missing = new Set<string>();
  for (const { currency, amount } of amounts) {
    const rate = rateOf(currency);
    if (rate === null) missing.add(currency);
    else total = total.plus(amount.times(rate));
  }
  return { total, missing: [...missing] };
}
