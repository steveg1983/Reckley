/**
 * A TRADE IN A SHARE PRICED ABROAD.
 *
 * Two currencies meet in one trade. The account's money is what left it or
 * arrived, and it is what the ledger, the events and the cost pool are kept
 * in. The security's own currency is what its price is in, and the holding
 * row keeps its average cost there so it can be read beside that price.
 *
 * THE CONTRACT NOTE GIVES BOTH, so both are asked for and neither is
 * invented: the price per unit in the security's currency, and the total in
 * the account's money. The rate is what the two amounts say
 * (utils/fx, 'derived'), and it is stored on the event, because without it
 * nothing could work out what a trade cost in the security's own currency
 * once another trade had been pooled with it.
 */

import { toDecimal, type DecimalInstance } from '../../utils/decimal';
import { rateToStorageString } from '../../utils/fx';
import { addsUnits, type InvestmentEventKind } from './events';
import { refoldPosition } from './refoldPosition';

export interface TradeMoney {
  /** The whole trade in the security's own currency, charges included. */
  own: DecimalInstance;
  /** The whole trade in the account's money: what moved. */
  amount: DecimalInstance;
  /** One unit in the account's money, charges apart. */
  price: DecimalInstance;
  /** Charges in the account's money. */
  costs: DecimalInstance;
  /** Account money for one unit of the security's currency; null when they are the same. */
  fxRate: string | null;
}

/**
 * One trade's figures in both currencies. `accountTotal` null means the
 * security is priced in the account's own money. Null back when the figures
 * cannot make a rate: a foreign trade worth nothing on either side.
 */
export function tradeMoney(trade: {
  side: 'buy' | 'sell';
  quantity: DecimalInstance;
  price: DecimalInstance;
  costs: DecimalInstance;
  accountTotal: DecimalInstance | null;
}): TradeMoney | null {
  const gross = trade.quantity.times(trade.price);
  const own = trade.side === 'buy' ? gross.plus(trade.costs) : gross.minus(trade.costs);
  if (trade.accountTotal === null) {
    return { own, amount: own, price: trade.price, costs: trade.costs, fxRate: null };
  }
  if (own.lessThanOrEqualTo(0) || trade.accountTotal.lessThanOrEqualTo(0)) return null;
  const rate = trade.accountTotal.dividedBy(own);
  return {
    own,
    amount: trade.accountTotal,
    price: trade.price.times(rate),
    costs: trade.costs.times(rate),
    fxRate: rateToStorageString(rate)
  };
}

interface RatedEvent {
  kind: InvestmentEventKind;
  quantity: string;
  amount: string;
  splitFrom?: string | null;
  fxRate?: string | null;
}

/**
 * The same events with their costs in the security's own currency, oldest
 * first, ready for {@link refoldPosition}.
 *
 * A buy recorded before rates were stored has none. ONE such buy can still be
 * worked out exactly: the pool's cost today is known (the holding row says
 * it) and every other part of it is, so the missing part is what is left.
 * Two cannot, and the answer is null rather than a guess.
 */
export function inOwnCurrency<T extends RatedEvent>(
  events: readonly T[],
  /** What the units held now cost, in the security's own currency. */
  costBasis: DecimalInstance
): T[] | null {
  const missing = events.filter((event) => addsUnits(event.kind) && event.fxRate == null);
  if (missing.length > 1) return null;

  const withMissing = (cost: DecimalInstance): T[] =>
    events.map((event) => {
      if (!addsUnits(event.kind)) return event;
      const own = event.fxRate == null ? cost : toDecimal(event.amount).dividedBy(event.fxRate);
      return { ...event, amount: own.toString() };
    });
  if (missing.length === 0) return withMissing(toDecimal(0));

  const poolCost = (cost: DecimalInstance): DecimalInstance | null => {
    const position = refoldPosition(withMissing(cost));
    return position === null ? null : position.quantity.times(position.averageCost);
  };
  // The pool's cost moves in a straight line with the missing one, so two
  // readings of it say where the real one lies.
  const without = poolCost(toDecimal(0));
  const withOne = poolCost(toDecimal(1));
  if (without === null || withOne === null || withOne.equals(without)) return null;
  return withMissing(costBasis.minus(without).dividedBy(withOne.minus(without)));
}
