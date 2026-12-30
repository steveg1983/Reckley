import { useEffect, useMemo, useState } from 'react';
import { useRatesVersion } from './useRatesVersion';
import { getHistoricalRates, type HistoricalRates } from '../services/historicalRatesService';
import { ratesNeeded, type DayRates } from '../services/investments/priceConversion';
import type { SymbolPricePoint } from '../services/investments/investmentValuation';
import { toDecimal } from '../utils/decimal';

/** Local midday: the rates service reads a Date by its local day. */
const middayOf = (day: string): Date => new Date(`${day}T12:00:00`);

/**
 * The daily rates that turn these positions' prices into their accounts'
 * money (services/investments/priceConversion). Null until they arrive, for
 * good if they cannot, and at once when no price is in another currency:
 * nothing is fetched then.
 */
export function usePriceRates(
  positions: ReadonlyArray<{ symbol: string | null; currency: string }>,
  prices: readonly SymbolPricePoint[]
): DayRates | null {
  const ratesVersion = useRatesVersion();
  const needed = useMemo(() => ratesNeeded(positions, prices), [positions, prices]);
  // A primitive, so a fresh object with the same answer asks for nothing.
  const wanted = needed === null ? null : `${needed.from}|${needed.currencies.join(',')}`;
  const [loaded, setLoaded] = useState<{ wanted: string; rates: HistoricalRates } | null>(null);

  useEffect(() => {
    if (wanted === null) return;
    let cancelled = false;
    const [from, currencies] = wanted.split('|');
    void (async () => {
      try {
        const rates = await getHistoricalRates(currencies.split(','), middayOf(from), new Date());
        if (!cancelled) setLoaded({ wanted, rates });
      } catch {
        // No rates: the positions count at cost, and the basis line says so.
        if (!cancelled) setLoaded(null);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [wanted, ratesVersion]);

  return useMemo(() => {
    if (loaded === null || loaded.wanted !== wanted) return null;
    return (from, to, day) => {
      const date = middayOf(day);
      const perPoundFrom = loaded.rates.rateOn(date, from);
      const perPoundTo = loaded.rates.rateOn(date, to);
      if (!perPoundFrom || !perPoundTo) return null;
      return toDecimal(perPoundTo).dividedBy(toDecimal(perPoundFrom));
    };
  }, [loaded, wanted]);
}
