/**
 * WHAT MOVES WITH A TRADE'S DATE — and what a deleted holding takes with it.
 *
 * A recorded buy or sell is never one row. The event carries the trade; the
 * REGISTER carries its money — a funded buy's transfer legs, an unfunded
 * buy's opening-position row (openingPosition.ts), a sale's proceeds and its
 * realised-gain line — and the price table carries the price the trade
 * implied. Move the event's date alone and the ledger says the money arrived
 * on one day while the valuation says the position existed from another: the
 * exact disagreement the opening-position work exists to prevent.
 *
 * This module is the single answer to "which register rows belong to this
 * trade". It matches by the same descriptions the writers write — built here
 * from the same formatter, so a drift in either place fails the tests rather
 * than silently orphaning rows — plus the trade's own date, which is what
 * separates two identical buys a month apart.
 *
 * The owner's first live use is also the motivating counterexample: a row
 * whose date was already changed BY HAND matches nothing here, and that is
 * correct — this helper must never guess at rows the owner has taken over.
 * The caller says so instead of moving something it cannot vouch for.
 */

import { toDecimal } from '../../utils/decimal';
import { formatDecimal } from '../../utils/decimal-format';
import { ledgerDayOf } from '../../utils/dayKey';
import { leftoverDividendDescription, reinvestedDividendDescription } from './dividends';
import type { InvestmentEventKind } from './events';

/** The slice of Transaction this decision reads. */
export interface TransactionForTradeMove {
  id: string;
  accountId: string;
  /** YYYY-MM-DD or Date — normalised inside. */
  date: string | Date;
  description: string;
}

/** The slice of InvestmentEvent this decision reads. */
export interface EventForTradeMove {
  /** YYYY-MM-DD. */
  date: string;
  kind: InvestmentEventKind;
  /** Decimal string. */
  quantity: string;
  symbol: string | null;
}

/**
 * Every description a trade's register rows can carry, verbatim from the
 * writers: Investments.tsx's buy/sell legs use formatDecimal(qty, 4); the
 * opening-position row uses the quantity's own toString.
 */
export function tradeRowDescriptions(event: EventForTradeMove): string[] {
  if (event.symbol === null) return [];
  const quantity = toDecimal(event.quantity);
  const formatted = formatDecimal(quantity, 4);
  if (event.kind === 'buy') {
    return [
      `Buy ${formatted} ${event.symbol}`,
      `Opening position — ${quantity.toString()} ${event.symbol}`,
    ];
  }
  if (event.kind === 'reinvest') {
    // The income row that carries the new shares' cost, and the cash that was
    // left over. A split and a write-off move no money, so they have no row.
    return [
      reinvestedDividendDescription(quantity, event.symbol),
      leftoverDividendDescription(quantity, event.symbol),
    ];
  }
  if (event.kind === 'sell') {
    return [
      `Sell ${formatted} ${event.symbol}`,
      // The sale's income leg, dated the same day by the same write.
      `Realised gain — ${event.symbol}`,
      `Realised loss — ${event.symbol}`,
    ];
  }
  return [];
}

/**
 * The register rows that move with this trade: same day, and a description
 * the trade's own writers produced. Both legs of a transfer match (the
 * counterpart copies the description), which is the point — a date that
 * moved on one side only would strand the pair across days.
 */
export function tradeDateCompanions(
  event: EventForTradeMove,
  transactions: readonly TransactionForTradeMove[]
): string[] {
  const wanted = new Set(tradeRowDescriptions(event));
  if (wanted.size === 0) return [];
  return transactions
    .filter((row) => ledgerDayOf(row.date) === event.date && wanted.has(row.description))
    .map((row) => row.id);
}

/**
 * THE OFFER a deleted holding can make — every register row its own trades
 * wrote and would otherwise leave standing (owner, 1 Sep 2026: "offer to
 * help delete all trace of it ever existing").
 *
 * Matched per event by the writers' exact descriptions and the trade's own
 * date, exactly as tradeDateCompanions matches a move — so a row the owner
 * has redated or reworded matches NOTHING and stays, which is this module's
 * standing rule: never guess at rows the owner has taken over. The caller
 * names that in the dialog rather than pretending completeness.
 *
 * Two deliberate exclusions:
 *  - Opening-position rows, because the delete already takes them
 *    unconditionally (openingPositionRowsFor) — offering them would promise
 *    a choice that does not exist.
 *  - The counterpart legs in OTHER accounts, because the server's
 *    pair-delete removes both legs from one id — returning the far leg too
 *    would double-delete, and rows elsewhere that merely share a
 *    description must never be touched.
 */
export function holdingTraceRows(
  events: readonly EventForTradeMove[],
  accountId: string,
  transactions: readonly TransactionForTradeMove[]
): string[] {
  const matched = new Set<string>();
  for (const event of events) {
    for (const id of tradeDateCompanions(event, transactions)) matched.add(id);
  }
  return transactions
    .filter(
      (row) =>
        matched.has(row.id) &&
        row.accountId === accountId &&
        !row.description.startsWith('Opening position — ')
    )
    .map((row) => row.id);
}

/**
 * Rows in the holding's own account worded exactly as its trades word theirs,
 * on a day none of those trades has: most often a trade's row redated by hand.
 * They are the person's to judge, so the dialog names them and leaves them
 * unticked. Without this they stayed in the balance and nothing said so.
 */
export function holdingRedatedRows(
  events: readonly EventForTradeMove[],
  accountId: string,
  transactions: readonly TransactionForTradeMove[]
): string[] {
  const worded = new Set(events.flatMap(tradeRowDescriptions));
  const onItsDay = new Set(events.flatMap((event) => tradeDateCompanions(event, transactions)));
  return transactions
    .filter(
      (row) =>
        row.accountId === accountId &&
        worded.has(row.description) &&
        !onItsDay.has(row.id) &&
        !row.description.startsWith('Opening position — ')
    )
    .map((row) => row.id);
}

/**
 * The opening-position rows a DELETED holding leaves behind — matched by
 * shape and symbol, deliberately NOT by date or quantity: a row the owner
 * has redated (or a holding whose units were edited) is still this
 * position's cost, and a deleted position's cost left standing double-counts
 * the moment the holding is re-added.
 *
 * Only the synthetic opening rows. A funded buy's transfer stays: it records
 * money that genuinely moved between two accounts, and deleting the holding
 * does not unmove it.
 */
export function openingPositionRowsFor(
  accountId: string,
  symbol: string,
  transactions: readonly TransactionForTradeMove[]
): string[] {
  return transactions
    .filter(
      (row) =>
        row.accountId === accountId &&
        row.description.startsWith('Opening position — ') &&
        row.description.endsWith(` ${symbol}`)
    )
    .map((row) => row.id);
}
