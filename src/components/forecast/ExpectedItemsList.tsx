import React from 'react';
import { useCurrencyDecimal } from '../../hooks/useCurrencyDecimal';
import { formatDate } from '../../utils/dateFormatter';
import { formatCount } from '../../utils/localeFormat';
import { aboutAmount } from '../../utils/aboutAmount';
import { expectedTotal, type ExpectedItem, type ExpectedItems } from '../../utils/expectedItems';

/**
 * What is EXPECTED on this account, drawn beneath the register (owner, 1-2 Dec
 * 2026): "A prediction is never a transaction."
 *
 * Drawn the way PendingAtBankList draws what the bank has not posted, because
 * it is the same kind of thing said with less certainty: a dashed rule between
 * the ledger and what is not in it, faded rows, no colour, nothing to press.
 * An expected payment cannot be ticked, reconciled or edited; there is nothing
 * there yet. The caption says what the rows are and where they came from, or
 * a faded row reads as one that failed to load.
 *
 * The late come first, worded "Expected, not yet seen": still counted, still
 * likely. Beneath the total, anything unseen for longer than the grace is said
 * to have been dropped from the forecast, so a payment that silently stopped
 * being counted is never a figure that silently vanished.
 */
export interface ExpectedItemsListProps {
  items: ExpectedItems;
  currency?: string;
}

const LATE_WORDS = 'Expected, not yet seen';

export default function ExpectedItemsList({ items, currency }: ExpectedItemsListProps): React.JSX.Element | null {
  const { formatCurrency } = useCurrencyDecimal();
  const { expected, dropped } = items;
  if (expected.length === 0 && dropped.length === 0) return null;

  const money = (item: ExpectedItem): string =>
    item.about ? aboutAmount(formatCurrency(item.amount, currency)) : formatCurrency(item.amount, currency);
  const count = expected.length;

  return (
    <section
      aria-label="Expected"
      data-testid="expected-items"
      className="mt-3 pt-3 border-t-2 border-dashed border-gray-300 dark:border-gray-600"
    >
      <p className="px-3 text-xs text-gray-500 dark:text-gray-400">
        <span className="font-semibold text-gray-600 dark:text-gray-300">Expected</span>
        {' · '}
        {/* "Items", not "payments": income and transfers are listed here too. */}
        {count === 1 ? '1 item' : `${formatCount(count)} items`} over the next 30 days, from the regular payments,
        income and transfers you have confirmed. A forecast: not in your ledger and not counted in any balance here.
        The real one appears as a transaction when it arrives, and the amount can differ.
      </p>

      {count > 0 && (
        <>
          <ul className="mt-2 text-sm text-gray-400 dark:text-gray-500 italic">
            {expected.map(item => (
              <li key={`${item.patternKey}-${item.date}`} className="flex items-baseline gap-3 px-3 py-1.5">
                <span className="w-24 shrink-0 tabular-nums">{formatDate(`${item.date}T00:00:00`)}</span>
                <span className="flex-1 min-w-0 truncate">
                  {item.label}
                  {item.state === 'late' && <span className="ml-2 not-italic text-xs">{LATE_WORDS}</span>}
                </span>
                <span className="shrink-0 tabular-nums">{money(item)}</span>
              </li>
            ))}
          </ul>

          <p className="mt-1 px-3 flex items-baseline justify-between text-xs text-gray-500 dark:text-gray-400">
            <span>Expected over the next 30 days</span>
            <span className="tabular-nums font-semibold">{formatCurrency(expectedTotal(expected), currency)}</span>
          </p>
        </>
      )}

      {dropped.length > 0 && (
        <div className="mt-3">
          <p className="px-3 text-xs text-gray-500 dark:text-gray-400">
            Not seen: dropped from the forecast. Each was due more than a week ago and has not arrived, so it is no
            longer counted. Later payments of the same kind still are.
          </p>
          <ul className="mt-1 text-sm text-gray-400 dark:text-gray-500 italic">
            {dropped.map(item => (
              <li key={`${item.patternKey}-${item.date}`} className="flex items-baseline gap-3 px-3 py-1.5">
                <span className="w-24 shrink-0 tabular-nums">{formatDate(`${item.date}T00:00:00`)}</span>
                <span className="flex-1 min-w-0 truncate">{item.label}</span>
                <span className="shrink-0 tabular-nums">{money(item)}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
