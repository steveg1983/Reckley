import { useCallback, useEffect, useState } from 'react';
import { getExchangeRatesWithProvenance, provenanceFor } from '../utils/currency-decimal';
import { useRatesVersion } from './useRatesVersion';
import { getHistoricalRates } from '../services/historicalRatesService';
import { todayIsoDay } from '../utils/futureDate';
import { formatShortDate } from '../utils/dateFormatter';
import { toDecimal, type DecimalInstance } from '../utils/decimal';

/**
 * What one unit of each of these currencies is worth in `to`, on a day: how
 * figures in several currencies are added up without guessing.
 *
 * Today is read from the rates every other converted total on the page uses. A
 * past day is read from that day's published rates, never today's.
 */
export interface RatesTo {
  /** Still asking. Nothing is known yet, so nothing should be said yet. */
  loading: boolean;
  /** Units of `to` for one of `currency`, or null when there is no rate. */
  rateOf: (currency: string) => DecimalInstance | null;
  /** Which rates these are, to follow the total they made: "at today’s rates". */
  basis: string;
}

const ONE = toDecimal(1);

export function useRatesTo(currencies: readonly string[], to: string, day?: string): RatesTo {
  const ratesVersion = useRatesVersion();
  const foreign = [...new Set(currencies)].filter((currency) => currency !== to).sort();
  const pastDay = day !== undefined && day < todayIsoDay() ? day : '';
  // A primitive, so a fresh list with the same answer asks for nothing.
  const wanted = foreign.length === 0 ? null : `${to}|${pastDay}|${foreign.join(',')}`;
  const [loaded, setLoaded] = useState<{
    wanted: string;
    perPound: ReadonlyMap<string, number>;
    basis: string;
  } | null>(null);

  useEffect(() => {
    if (wanted === null) return;
    let live = true;
    const [target, onDay, list] = wanted.split('|');
    const asked = [target, ...list.split(',')];
    void (async () => {
      const perPound = new Map<string, number>();
      let basis = '';
      try {
        if (onDay === '') {
          const { rates, provenance } = await getExchangeRatesWithProvenance();
          for (const currency of asked) if (rates[currency]) perPound.set(currency, rates[currency]);
          const { source, linkOff, asOf } = provenanceFor(provenance, asked);
          if (source === 'kept') basis = `at rates last updated ${formatShortDate(asOf)}`;
          else if (source !== 'fallback') basis = 'at today’s rates';
          else basis = linkOff
            ? 'at approximate rates, because none have been entered'
            : 'at stored rates, because today’s could not be fetched';
        } else {
          const date = new Date(`${onDay}T12:00:00`);
          // To today, not to the day: asking for less would shorten what the device holds.
          const history = await getHistoricalRates(asked, date, new Date());
          for (const currency of asked) {
            const rate = history.rateOn(date, currency);
            if (rate) perPound.set(currency, rate);
          }
          basis = `at the rates for ${formatShortDate(date)}`;
        }
      } catch {
        // No rates. rateOf answers null, and the total says so instead of guessing.
        perPound.clear();
      }
      if (live) setLoaded({ wanted, perPound, basis });
    })();
    return () => {
      live = false;
    };
  }, [wanted, ratesVersion]);

  const current = loaded !== null && loaded.wanted === wanted ? loaded : null;
  const rateOf = useCallback(
    (currency: string): DecimalInstance | null => {
      if (currency === to) return ONE;
      const from = current?.perPound.get(currency);
      const into = current?.perPound.get(to);
      return from && into ? toDecimal(into).dividedBy(toDecimal(from)) : null;
    },
    [current, to]
  );
  return { loading: wanted !== null && current === null, rateOf, basis: current?.basis ?? '' };
}

/** The sum in one currency, or the currencies that have no rate to add them with. */
export function sumInOneCurrency(
  amounts: ReadonlyArray<{ currency: string; amount: DecimalInstance }>,
  rateOf: RatesTo['rateOf']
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
