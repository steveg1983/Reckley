import { useMemo } from 'react';
import { useCurrencyDecimal } from '../hooks/useCurrencyDecimal';
import { holdingLabel } from '../services/investments/holdingLabel';
import { inLabelOrder } from '../services/investments/holdingOrder';
import { sumInOneCurrency, useRatesTo } from '../hooks/useRatesTo';
import { toDecimal, type DecimalInstance } from '../utils/decimal';
import { formatDecimal } from '../utils/decimal-format';
import { RefreshCwIcon, AlertCircleIcon, InfoIcon } from './icons';
import { NarrowLine } from './reports/NarrowLine';
import { COLUMN_FROM, NAME_WRAPS } from './reports/narrowColumns';
// Type-only, so this one costs a bundle nothing either way — and it is moved
// with its neighbour anyway, because the next person to need a VALUE from this
// module should find the lifted path already in front of them.
import { formatUnitPrice } from '../utils/currency-decimal';
import type { InvestmentHolding } from '../services/investments/holding';
import { hasLivePrice, outOfDateDays } from '../services/investments/livePrice';
import { formatShortDate } from '../utils/dateFormatter';
import { formatCount } from '../utils/localeFormat';

/**
 * What the holdings are worth AT THE LAST PRICE WE FETCHED.
 *
 * ── THIS IS NOT THE PORTFOLIO VALUE ─────────────────────────────────────────
 * The Investments page's headline "Portfolio Value" comes from the LEDGER —
 * opening balance plus every transaction across the investment↔cash pair
 * (utils/portfolioSummary). That is the figure that agrees with the Accounts
 * page and the net-worth report to the penny, and it is the page's source of
 * truth.
 *
 * This panel is a second, independent opinion: quantity × last price, per
 * symbol. It exists because a ledger says what went in and out, not what the
 * market thinks today. The two must NEVER be added together — the shares and
 * the cash that bought them are the same money — so this view is labelled as
 * market values throughout and is never summed into a headline tile.
 *
 * ── EVERY FIGURE SAYS WHEN IT WAS TRUE ──────────────────────────────────────
 * A price with no date is a claim about now that may be a month old. Each row
 * carries its own as-of date, and a holding that has never been priced says so
 * instead of showing £0.00 — which would read as "this is worthless".
 *
 * ── AN OLD LIVE PRICE IS A WARNING, A PRICE YOU SET IS NOT ──────────────────
 * The price service can refuse one overseas share for months while the rest
 * move (26 Dec 2026), and a grey date said so too quietly. A live price more
 * than a week old is named above the table and on its row. A holding with no
 * ticker has no live price: it says the person sets it, and Update quotes
 * never asks for it. Where no prices are fetched at all (the desktop edition)
 * that is every holding, so none is called old. services/investments/livePrice holds both rules.
 */

interface InvestmentMarketViewProps {
  holdings: readonly InvestmentHolding[];
  /** Account currency, used when a holding does not name its own. */
  fallbackCurrency: string;
  /** Fetches live prices. Absent where there are none to fetch, and then no button is drawn. */
  onUpdateQuotes?: () => void;
  /**
   * Opens the add-a-holding form for THIS account (the owner's ask, 27 Aug:
   * once an account holds something, adding the next one should not require
   * the page-level menu and its account list). Absent on closed cards.
   */
  onAddHolding?: () => void;
  /** Opens the many-at-once form for this account. Absent where that form is not offered. */
  onAddSeveral?: () => void;
  /**
   * Whether the holdings panel is open BELOW this view.
   *
   * P8b — a message must be true of the state it is rendered in. The empty
   * sentence tells the reader to open a panel; rendered while that panel is
   * already open, it instructs them to do what they have just done, to reveal
   * something already on screen. It belongs to the collapsed state, so it is
   * only drawn there. (Design, 27 Aug §2.)
   */
  holdingsPanelOpen?: boolean;
  /**
   * Opens this holding's register — buy, derived revaluations, revalue. When
   * absent the rows stay plain (the desktop edition has no price series yet,
   * so a click there would open a register of one line and a refusal).
   */
  onOpenRegister?: (holding: InvestmentHolding) => void;
  isUpdating: boolean;
  /** Shown above the table when the last update failed. */
  updateError?: string | null;
  /** Per-symbol reasons from the last update, for rows that could not price. */
  symbolErrors?: ReadonlyMap<string, string>;
}

const ZERO = toDecimal(0);

/** Rows sharing one currency, so a total is only shown when it means something. */
interface CurrencyGroup {
  currency: string;
  marketValue: DecimalInstance;
  costBasis: DecimalInstance;
  /** Rows in this currency that have never been priced. */
  unpriced: number;
}

export default function InvestmentMarketView({
  holdings,
  fallbackCurrency,
  onUpdateQuotes,
  onAddHolding,
  onAddSeveral,
  isUpdating,
  updateError = null,
  symbolErrors,
  holdingsPanelOpen = false,
  onOpenRegister
}: InvestmentMarketViewProps): React.JSX.Element | null {
  const { formatCurrency, displayCurrency } = useCurrencyDecimal();
  const pricesAreFetched = onUpdateQuotes !== undefined;

  /**
   * Totals are grouped BY CURRENCY first, each one a figure anybody can check.
   * The one combined figure goes under them, marked ≈ and naming its rates.
   */
  const groups = useMemo<CurrencyGroup[]>(() => {
    const byCurrency = new Map<string, CurrencyGroup>();
    for (const holding of holdings) {
      const currency = holding.currency || fallbackCurrency;
      const group = byCurrency.get(currency) ?? {
        currency,
        marketValue: ZERO,
        costBasis: ZERO,
        unpriced: 0
      };
      group.costBasis = group.costBasis.plus(holding.costBasis);
      if (holding.marketValue === null) {
        group.unpriced += 1;
      } else {
        group.marketValue = group.marketValue.plus(holding.marketValue);
      }
      byCurrency.set(currency, group);
    }
    return [...byCurrency.values()];
  }, [holdings, fallbackCurrency]);

  const rates = useRatesTo(groups.map((group) => group.currency), displayCurrency);
  const combined = groups.some((group) => group.currency !== displayCurrency) && !rates.loading
    ? sumInOneCurrency(
        groups.map((group) => ({ currency: group.currency, amount: group.marketValue })),
        rates.rateOf
      )
    : null;
  const unpricedInAll = groups.reduce((count, group) => count + group.unpriced, 0);

  /** The oldest price on the page — the age of the whole picture. */
  const oldestPrice = useMemo(() => {
    const dates = holdings
      .map((h) => h.lastUpdated)
      .filter((d): d is Date => d !== null)
      .map((d) => d.getTime());
    return dates.length > 0 ? new Date(Math.min(...dates)) : null;
  }, [holdings]);

  /** With no prices to fetch, every price here is one the person sets, ticker or not. */
  const isFetched = (symbol: string): boolean => pricesAreFetched && hasLivePrice(symbol);

  /** Live prices older than a week, by holding id: the figures here most likely to be wrong. */
  const outOfDate = useMemo(() => {
    const byId = new Map<string, number>();
    if (!pricesAreFetched) return byId;
    for (const holding of holdings) {
      const days = holding.quantity.isZero()
        ? null
        : outOfDateDays({ ...holding, hasPrice: holding.currentPrice !== null });
      if (days !== null) byId.set(holding.id, days);
    }
    return byId;
  }, [holdings, pricesAreFetched]);
  const outOfDateSymbols = inLabelOrder(holdings).filter((h) => outOfDate.has(h.id)).map((h) => holdingLabel(h).title);

  /** Nothing to press for when every holding here is one the person prices. */
  const canUpdateQuotes = holdings.some((holding) => isFetched(holding.symbol));

  /** What puts an old price right: only what this page can actually do. */
  const remedy = ` Press Update quotes${onOpenRegister ? ', or open the holding and set its price yourself' : ''}.`;

  if (holdings.length === 0) {
    // The panel below is already saying this, and saying it better — with the
    // control that acts on it. Two empty states stacked is one too many.
    if (holdingsPanelOpen) {
      return null;
    }
    return (
      <div className="text-center py-8 space-y-3">
        <p className="text-gray-500 dark:text-gray-400">
          No holdings recorded for this account.
        </p>
        {/* The door is VISIBLE, not behind Show holdings — nobody knows to
            press a toggle to find an add button (the owner, 28 Aug). */}
        {onAddHolding ? (
          <button
            type="button"
            onClick={onAddHolding}
            className="px-4 py-2 bg-[#1a2332] text-white rounded-lg hover:bg-secondary transition-colors"
          >
            Add your first holding
          </button>
        ) : (
          <p className="text-sm text-gray-500 dark:text-gray-400">
            Press Show holdings to add them and see market values.
          </p>
        )}
        {onAddSeveral && (
          <button
            type="button"
            onClick={onAddSeveral}
            className="block mx-auto text-sm text-gray-700 dark:text-gray-300 underline underline-offset-2 hover:text-gray-900 dark:hover:text-white"
          >
            Add several at once, from a statement or spreadsheet
          </button>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="text-lg font-semibold text-gray-900 dark:text-white">Market value</h3>
          <p className="text-sm text-gray-500 dark:text-gray-400">
            {onUpdateQuotes ? 'Units held × last fetched price.' : 'Units held × last price recorded.'}
            {oldestPrice
              ? ` Oldest price on this list: ${formatShortDate(oldestPrice)}.`
              : ' Nothing here has been priced yet.'}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {onAddSeveral && (
            <button
              type="button"
              onClick={onAddSeveral}
              className="px-4 py-2 rounded-lg border border-gray-300 dark:border-gray-600 text-gray-900 dark:text-white hover:bg-gray-50 dark:hover:bg-gray-700/50 transition-colors"
            >
              Add several
            </button>
          )}
          {onAddHolding && (
            <button
              type="button"
              onClick={onAddHolding}
              className="px-4 py-2 rounded-lg border border-gray-300 dark:border-gray-600 text-gray-900 dark:text-white hover:bg-gray-50 dark:hover:bg-gray-700/50 transition-colors"
            >
              Add holding
            </button>
          )}
          {canUpdateQuotes && (
            <button
              type="button"
              onClick={onUpdateQuotes}
              disabled={isUpdating}
              className="flex items-center gap-2 px-4 py-2 bg-[#1a2332] text-white rounded-lg hover:bg-secondary transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <RefreshCwIcon size={16} className={isUpdating ? 'animate-spin' : ''} aria-hidden="true" />
              {isUpdating ? 'Updating…' : 'Update quotes'}
            </button>
          )}
        </div>
      </div>

      {/* SAYING WHICH NUMBER IS WHICH is part of the feature, not decoration:
          without it a reader has two "portfolio" figures and no idea which.
          The words changed on 29 Aug 2026, when the Accounts page stopped
          showing registers under a headline that valued holdings at market —
          this note still told the old story ("not added to it"), and a note
          that contradicts the page it explains is worse than none. */}
      <div className="flex items-start gap-2 rounded-lg bg-gray-50 dark:bg-gray-700/50 border border-gray-200 dark:border-gray-700 p-3">
        <InfoIcon size={16} className="mt-0.5 shrink-0 text-gray-500 dark:text-gray-400" aria-hidden="true" />
        <p className="text-sm text-gray-800 dark:text-gray-200">
          These are market values. What this account is <strong>worth</strong> — the figure on the
          Accounts page and in your net worth — is the money paid in, plus the gain or loss these
          holdings have made since. The register&rsquo;s own bottom line is shown beside it there,
          because that is the figure you reconcile against.
        </p>
      </div>

      {outOfDateSymbols.length > 0 && (
        <div className="flex items-start gap-2 rounded-lg bg-amber-50 dark:bg-amber-900/20 border border-amber-300 dark:border-amber-700 p-3">
          <AlertCircleIcon size={16} className="mt-0.5 shrink-0 text-amber-700 dark:text-amber-300" aria-hidden="true" />
          <p className="text-sm text-gray-800 dark:text-gray-200">
            <strong>
              {outOfDateSymbols.length === 1
                ? '1 price is out of date'
                : `${formatCount(outOfDateSymbols.length)} prices are out of date`}
            </strong>
            : {outOfDateSymbols.join(', ')}. The values here and in your net worth may be
            wrong.{remedy}
          </p>
        </div>
      )}

      {updateError && (
        <div role="alert" className="flex items-start gap-2 rounded-lg bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 p-3">
          <AlertCircleIcon size={16} className="mt-0.5 shrink-0 text-red-500" aria-hidden="true" />
          <p className="text-sm text-red-700 dark:text-red-300">{updateError}</p>
        </div>
      )}

      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-gray-500 dark:text-gray-400 border-b border-gray-200 dark:border-gray-700">
              <th scope="col" className="py-2 pr-3 font-medium">Holding</th>
              <th scope="col" className={`${COLUMN_FROM.md} py-2 px-3 font-medium text-right`}>Units</th>
              <th scope="col" className={`${COLUMN_FROM.md} py-2 px-3 font-medium text-right`}>Avg cost</th>
              <th scope="col" className={`${COLUMN_FROM.md} py-2 px-3 font-medium text-right`}>Price</th>
              <th scope="col" className="py-2 px-3 font-medium text-right">Market value</th>
              <th scope="col" className={`${COLUMN_FROM.md} py-2 pl-3 font-medium text-right`}>Gain / loss</th>
            </tr>
          </thead>
          <tbody>
            {inLabelOrder(holdings).map((holding) => {
              const currency = holding.currency || fallbackCurrency;
              const gain =
                holding.marketValue === null ? null : holding.marketValue.minus(holding.costBasis);
              const gainPercent =
                // A cost of pennies (a holding recorded with no real one) makes
                // a percentage of millions that says nothing.
                gain === null || holding.costBasis.lessThan(1)
                  ? null
                  : gain.dividedBy(holding.costBasis).times(100);
              // Neutral at zero: no gain is neither good news nor bad.
              const gainTone = gain === null || gain.isZero()
                ? 'text-gray-900 dark:text-white'
                : gain.greaterThan(0)
                  ? 'text-green-600 dark:text-green-400'
                  : 'text-red-600 dark:text-red-400';
              const gainSign = gain !== null && gain.greaterThan(0) ? '+' : '';
              const failure = symbolErrors?.get(holding.symbol);
              const daysOld = outOfDate.get(holding.id);
              const label = holdingLabel(holding);
              // How old the price is and whose it is, under the price.
              const priceNotes = (
                <>
                  {holding.lastUpdated && (
                    <span className="block text-xs text-gray-500 dark:text-gray-400">
                      {formatShortDate(holding.lastUpdated)}
                    </span>
                  )}
                  {daysOld !== undefined && (
                    <span className="block text-xs font-medium text-amber-700 dark:text-amber-300">
                      {formatCount(daysOld)} days old
                    </span>
                  )}
                  {!isFetched(holding.symbol) && (
                    <span className="block text-xs text-gray-500 dark:text-gray-400">
                      You set this price
                    </span>
                  )}
                </>
              );

              return (
                <tr
                  key={holding.id}
                  onClick={onOpenRegister ? () => onOpenRegister(holding) : undefined}
                  className={`border-b border-gray-100 dark:border-gray-700/50 last:border-0 ${
                    onOpenRegister ? 'cursor-pointer hover:bg-gray-50 dark:hover:bg-gray-800/50' : ''
                  }`}
                >
                  <td className={`py-3 pr-3 ${NAME_WRAPS}`}>
                    <span className="block font-medium text-gray-900 dark:text-white">
                      {label.title}
                    </span>
                    {label.detail !== null && (
                      <span className="block text-xs text-gray-500 dark:text-gray-400 md:truncate md:max-w-[16rem]">
                        {label.detail}
                      </span>
                    )}
                    {failure && (
                      <span className="block text-xs text-red-600 dark:text-red-400">
                        {/* The reason names its own symbol. */}
                        {failure}.{holding.currentPrice === null ? '' : ' The last price is still used.'}
                      </span>
                    )}
                    <NarrowLine until="md">
                      {formatDecimal(holding.quantity, 4)} units, average cost {formatUnitPrice(holding.averageCost, currency)}
                    </NarrowLine>
                    <NarrowLine until="md">
                      {holding.currentPrice === null ? 'Not priced' : (
                        <>
                          Price {formatCurrency(holding.currentPrice, currency)}
                          {priceNotes}
                        </>
                      )}
                    </NarrowLine>
                  </td>
                  <td className={`${COLUMN_FROM.md} py-3 px-3 text-right tabular-nums text-gray-900 dark:text-white`}>
                    {formatDecimal(holding.quantity, 4)}
                  </td>
                  <td className={`${COLUMN_FROM.md} py-3 px-3 text-right tabular-nums text-gray-900 dark:text-white`}>
                    {formatUnitPrice(holding.averageCost, currency)}
                  </td>
                  <td className={`${COLUMN_FROM.md} py-3 px-3 text-right tabular-nums`}>
                    {holding.currentPrice === null ? (
                      <span className="text-gray-400 dark:text-gray-500">Not priced</span>
                    ) : (
                      <>
                        <span className="block text-gray-900 dark:text-white">
                          {formatCurrency(holding.currentPrice, currency)}
                        </span>
                        {priceNotes}
                      </>
                    )}
                  </td>
                  <td className="py-3 pl-3 md:pr-3 text-right align-top md:align-middle whitespace-nowrap tabular-nums text-gray-900 dark:text-white">
                    {/* Never £0.00 for "we do not know" — that reads as worthless. */}
                    {holding.marketValue === null
                      ? <span className="text-gray-400 dark:text-gray-500">—</span>
                      : formatCurrency(holding.marketValue, currency)}
                    {gain !== null && (
                      <NarrowLine until="md" className={gainTone}>
                        {gainSign}{formatCurrency(gain, currency)}
                        {gainPercent && <span className="block">{gainSign}{formatDecimal(gainPercent, 2)}%</span>}
                      </NarrowLine>
                    )}
                  </td>
                  <td className={`${COLUMN_FROM.md} py-3 pl-3 text-right tabular-nums`}>
                    {gain === null ? (
                      <span className="text-gray-400 dark:text-gray-500">—</span>
                    ) : (
                      <>
                        <span className={`block whitespace-nowrap ${gainTone}`}>
                          {gainSign}
                          {formatCurrency(gain, currency)}
                        </span>
                        {gainPercent && (
                          <span className={`block text-xs ${gainTone}`}>
                            {gainSign}
                            {formatDecimal(gainPercent, 2)}%
                          </span>
                        )}
                      </>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <div className="space-y-1 border-t border-gray-200 dark:border-gray-700 pt-3">
        {groups.map((group) => (
          <div key={group.currency} className="flex items-baseline justify-between gap-3">
            <span className="text-sm text-gray-600 dark:text-gray-300">
              Market value ({group.currency})
              {group.unpriced > 0 && (
                <span className="text-xs text-gray-500 dark:text-gray-400">
                  {' '}
                  — excludes {group.unpriced} holding{group.unpriced === 1 ? '' : 's'} with no price
                </span>
              )}
            </span>
            <span className="font-semibold tabular-nums text-gray-900 dark:text-white">
              {formatCurrency(group.marketValue, group.currency)}
            </span>
          </div>
        ))}
        {combined !== null && (combined.missing.length > 0 ? (
          <p className="text-xs text-gray-500 dark:text-gray-400">
            No combined total: there is no exchange rate for {combined.missing.join(', ')} at the moment.
          </p>
        ) : (
          <div className="flex items-baseline justify-between gap-3 border-t border-gray-200 dark:border-gray-700 pt-2">
            <span className="text-sm font-medium text-gray-900 dark:text-white">
              Everything in {displayCurrency}
              <span className="text-xs font-normal text-gray-500 dark:text-gray-400">
                {' '}
                {rates.basis}
                {unpricedInAll > 0 && `, excludes ${formatCount(unpricedInAll)} with no price`}
              </span>
            </span>
            <span className="font-bold tabular-nums whitespace-nowrap text-gray-900 dark:text-white">
              ≈ {formatCurrency(combined.total, displayCurrency)}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}
