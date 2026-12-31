/**
 * The investment valuation, fetched once and shared by every value surface.
 *
 * One hook because the penny-identical-trio guard demands one answer: the
 * net-worth series, the balance reports, the dashboard trio and the
 * Investments headline all take their valuation term from the SAME build
 * over the SAME three reads (every event, every price, every holding), so
 * two surfaces cannot value the same position differently by fetching at
 * different moments.
 *
 * Until the reads land — and on the device edition, whose seam answers all
 * three with an honest empty — the valuation is EMPTY: deltaAt is zero
 * everywhere, and every surface renders exactly the ledger figures it
 * always did. No loading state leaks: a chart drawn from the ledger is not
 * wrong, it is the pre-3b truth, and the valued redraw follows in one
 * render when the term arrives.
 */
import { useEffect, useMemo, useState } from 'react';
import { dataPort } from '@data';
import {
  buildInvestmentValuation,
  type InvestmentValuation,
  type SymbolPricePoint
} from '../services/investments/investmentValuation';
import type { InvestmentEvent } from '../services/investments/events';
import type { InvestmentHolding } from '../services/investments/holding';
import { toDecimal } from '../utils/decimal';
import { usePriceRates } from './usePriceRates';
import {
  clearValuationUnread,
  markValuationTrying,
  markValuationUnread,
  useInvestmentValuationVersion
} from '../services/investments/valuationSignal';

// One shared zero — a fresh Decimal per deltaAt call would churn in the walks.
const zero = toDecimal('0');

/**
 * THE STALENESS SIGNAL (owner, 30 Aug, watching a deleted position keep its
 * −£374.71 on the Overview while the register stood empty: "The 3 areas
 * should all be the same, all the time"). Every mutation bumps one shared
 * version and every mounted instance of the hook re-reads.
 */
export { bumpInvestmentValuation, useInvestmentValuationVersion } from '../services/investments/valuationSignal';

const NO_PRICES: readonly SymbolPricePoint[] = [];

const EMPTY: InvestmentValuation = {
  deltaAt: () => zero,
  accountIds: new Set<string>(),
  unpricedPositions: 0,
  currencyMismatches: 0,
  convertedPositions: 0
};

export function useInvestmentValuation(): InvestmentValuation {
  const version = useInvestmentValuationVersion();
  const [inputs, setInputs] = useState<{
    events: InvestmentEvent[];
    holdings: InvestmentHolding[];
    prices: SymbolPricePoint[];
  } | null>(null);

  const [surface] = useState(() => Symbol('valuation'));
  useEffect(() => () => clearValuationUnread(surface), [surface]);

  useEffect(() => {
    let cancelled = false;
    markValuationTrying(surface);
    void (async () => {
      try {
        const [events, prices, holdings] = await Promise.all([
          dataPort.listAllInvestmentEvents(),
          dataPort.listAllInvestmentPrices(),
          dataPort.listInvestments()
        ]);
        if (cancelled) return;
        setInputs({ events, holdings, prices });
        clearValuationUnread(surface);
      } catch {
        // Never fatal: the last valuation read stays, or the ledger alone at
        // cost if there was none. But an at-cost net worth is a wrong one, so
        // it is said at the top of the page (components/LedgerNotice).
        if (cancelled) return;
        setInputs(held => held ?? { events: [], holdings: [], prices: [] });
        markValuationUnread(surface);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [version, surface]);

  const positions = useMemo(
    () => (inputs === null ? [] : [...inputs.events, ...inputs.holdings]),
    [inputs]
  );
  const rates = usePriceRates(positions, inputs?.prices ?? NO_PRICES);

  return useMemo(() => {
    if (inputs === null) return EMPTY;
    return buildInvestmentValuation(inputs.events, inputs.holdings, inputs.prices, rates);
  }, [inputs, rates]);
}
