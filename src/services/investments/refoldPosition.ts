/**
 * A position's snapshot row, re-derived from its surviving trades.
 *
 * Deleting one trade (owner, 30 Aug: a buy recorded against the wrong fund
 * — "I want to delete it") leaves the holding row's pooled quantity and
 * average cost describing a history that no longer exists. This fold is the
 * registers' own s.104 arithmetic — buys and reinvested dividends add
 * quantity and cost, sells and write-offs remove their proportional share of
 * the pool, a split multiplies the units and leaves the cost — run over what
 * remains, so the snapshot says what the surviving trades say.
 *
 * Null when nothing survives: an empty position has no snapshot to state,
 * and the caller refuses the deletion up front rather than leaving a
 * holding row that claims units no trade delivered.
 */

import { toDecimal, type DecimalInstance } from '../../utils/decimal';
import { addsUnits, removesUnits, splitFactor, unitsAfterSplit, type InvestmentEventKind } from './events';

export interface EventForRefold {
  kind: InvestmentEventKind;
  /** Decimal strings, as the events carry them. */
  quantity: string;
  amount: string;
  /** A split's old units; see events.ts. */
  splitFrom?: string | null;
}

export function refoldPosition(
  events: readonly EventForRefold[]
): { quantity: DecimalInstance; averageCost: DecimalInstance } | null {
  let poolQty = toDecimal('0');
  let poolCost = toDecimal('0');
  for (const event of events) {
    const quantity = toDecimal(event.quantity);
    if (addsUnits(event.kind)) {
      poolQty = poolQty.plus(quantity);
      poolCost = poolCost.plus(toDecimal(event.amount));
    } else if (event.kind === 'split') {
      // More units (or fewer), the same cost: only the average moves.
      const factor = splitFactor(event);
      if (factor !== null) poolQty = unitsAfterSplit(poolQty, factor);
    } else if (removesUnits(event.kind)) {
      // Sells and write-offs leave at pooled cost — the registers' rule.
      const leaving = quantity.greaterThan(poolQty) ? poolQty : quantity;
      const costOut = poolQty.isZero() ? toDecimal('0') : poolCost.times(leaving).dividedBy(poolQty);
      poolQty = poolQty.minus(leaving);
      poolCost = poolCost.minus(costOut);
    }
  }
  if (poolQty.isZero() || poolQty.isNegative()) return null;
  return { quantity: poolQty, averageCost: poolCost.dividedBy(poolQty) };
}
