import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react';
import { dataPort } from '@data';
import { Modal, ModalBody, ModalFooter } from './common/Modal';
import DatePicker from './common/DatePicker';
import MoneyInput from './common/MoneyInput';
import StockSymbolSearch from './StockSymbolSearch';
import type { HoldingFormValues, PurchaseDetails } from './PortfolioManager';
import { fetchQuotes, type StockQuote } from '../services/stockPriceService';
import { getHistoricalRates, type HistoricalRates } from '../services/historicalRatesService';
import { ASSET_TYPE_LABELS, assetTypeFromLookup } from '../services/investments/assetTypes';
import { INVESTMENT_ASSET_TYPES, type InvestmentAssetType, type InvestmentHolding } from '../services/investments/holding';
import {
  BULK_FIELDS,
  HoldingPartlySavedError,
  bulkSymbol,
  checkBulkRow,
  emptyBulkRow,
  matchColumns,
  pricesDisagree,
  readBulkRows,
  readBulkTable,
  repeatedSymbols,
  type BulkCheck,
  type BulkField,
  type BulkHolding,
  type BulkMapping,
  type BulkRow,
  type BulkTable
} from '../services/investments/bulkHoldings';
import { hasLivePrice } from '../services/investments/livePrice';
import { toDecimal, parseUnitPriceInput } from '../utils/decimal';
import { formatCurrency, formatUnitPrice } from '../utils/currency-decimal';
import { supportedCurrencies } from '../utils/currency';
import { formatShortDate, isUKDateFormat } from '../utils/dateFormatter';
import { ledgerDate } from '../utils/dayKey';
import { keepActivityQuiet } from '../utils/quietActivity';
import { todayIsoDay } from '../utils/futureDate';
import { rateToDisplayString } from '../utils/fx';
import { countWithNoun } from '../utils/archive';
import { formatCount } from '../utils/localeFormat';
import type { Account } from '../types';

/**
 * Many holdings at once: paste or choose a table, say which column is which,
 * check every line, then save the lines that are ready.
 *
 * services/investments/bulkHoldings does the reading and the checking and
 * says what is never guessed. This draws it, asks the price service about the
 * tickers, and saves line by line through the page's one writer. A line that
 * fails stays with its reason; a line that is in leaves the list, so pressing
 * the button again can never hold the same shares twice.
 */

interface AddHoldingsModalProps {
  account: Pick<Account, 'name' | 'currency'>;
  /** What this account holds already. */
  holdings: readonly InvestmentHolding[];
  /** The portfolio's own nested cash, in its currency. */
  fundingAccounts: readonly Account[];
  /** Writes one holding and what goes with it. Does not reload. */
  onSave: (values: HoldingFormValues, purchase: PurchaseDetails) => Promise<void>;
  /** Called after a run, with the symbols now held, so the page can catch up. */
  onSaved: (symbols: string[]) => void;
  onClose: () => void;
  /** False where there are no live prices to ask for: tickers and prices are typed. */
  canLookUpShares?: boolean;
}

const FIELD_LABELS: Readonly<Record<BulkField, string>> = {
  name: 'Name',
  ticker: 'Ticker',
  code: 'ISIN or SEDOL',
  units: 'Units',
  cost: 'Total cost',
  unitCost: 'Cost per unit',
  price: 'Price now',
  date: 'Date bought',
  currency: 'Currency it is priced in'
};

const inputClass =
  'w-full px-3 py-2 text-sm border border-gray-300 dark:border-gray-600 rounded-lg focus:border-transparent bg-white dark:bg-gray-700 text-gray-900 dark:text-white';
/** The date field brings its own padding (see DatePicker's `size`). */
const dateClass =
  'w-full text-sm border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-white';
const labelClass = 'block text-xs font-medium text-gray-600 dark:text-gray-300 mb-1';
const quietButton =
  'text-sm text-gray-700 dark:text-gray-300 underline underline-offset-2 hover:text-gray-900 dark:hover:text-white';
const secondaryButton =
  'px-4 py-2 rounded-lg border border-gray-300 dark:border-gray-600 text-gray-900 dark:text-white hover:bg-gray-50 dark:hover:bg-gray-700/50 transition-colors disabled:opacity-50';
const primaryButton =
  'px-4 py-2 bg-[#1a2332] text-white rounded-lg hover:bg-secondary transition-colors disabled:opacity-50 disabled:cursor-not-allowed';

/** A review line, and what the person chose about it that no table states. */
interface ReviewRow extends BulkRow {
  assetType: InvestmentAssetType;
}

const middayOf = (day: string): Date => new Date(`${day}T12:00:00`);

export default function AddHoldingsModal({
  account,
  holdings,
  fundingAccounts,
  onSave,
  onSaved,
  onClose,
  canLookUpShares = true
}: AddHoldingsModalProps): React.JSX.Element {
  const [stage, setStage] = useState<'paste' | 'columns' | 'review'>('paste');
  const [text, setText] = useState('');
  const [readError, setReadError] = useState('');
  const [table, setTable] = useState<BulkTable | null>(null);
  const [mapping, setMapping] = useState<BulkMapping>({});
  const [rows, setRows] = useState<ReviewRow[]>([]);
  const [leftOut, setLeftOut] = useState<string[]>([]);
  const [sharedDate, setSharedDate] = useState(todayIsoDay());
  /** For ticker lines nothing gives a currency for. '' until chosen: it is asked, never assumed. */
  const [sharedCurrency, setSharedCurrency] = useState('');
  const [pricesOn, setPricesOn] = useState(todayIsoDay());
  const [fundingId, setFundingId] = useState('');
  const [onlyUnready, setOnlyUnready] = useState(false);
  const [findingId, setFindingId] = useState<string | null>(null);

  const [quotes, setQuotes] = useState<ReadonlyMap<string, StockQuote>>(new Map());
  const [quoteErrors, setQuoteErrors] = useState<ReadonlyMap<string, string>>(new Map());
  const [rates, setRates] = useState<{ wanted: string; table: HistoricalRates | null } | null>(null);

  const [progress, setProgress] = useState<{ done: number; of: number } | null>(null);
  const [failures, setFailures] = useState<ReadonlyMap<string, string>>(new Map());
  /** Lines that are in, with something beside them that is not. */
  const [notes, setNotes] = useState<string[]>([]);
  const [savedCount, setSavedCount] = useState(0);
  const [savedSymbols, setSavedSymbols] = useState<ReadonlySet<string>>(new Set());
  const [hasSaved, setHasSaved] = useState(false);
  const stopRequested = useRef(false);
  const nextRowId = useRef(0);
  const isSaving = progress !== null;

  // From the first save until this closes, and not only while a run is going:
  // the last line's rows can reach the screen after the run has ended.
  useEffect(() => (hasSaved ? keepActivityQuiet() : undefined), [hasSaved]);

  const lookUp = useCallback(async (symbols: readonly string[]): Promise<void> => {
    if (!canLookUpShares) return;
    const wanted = symbols.map((symbol) => symbol.trim().toUpperCase()).filter(hasLivePrice);
    if (wanted.length === 0) return;
    try {
      const batch = await fetchQuotes(wanted);
      setQuotes((now) => new Map([...now, ...batch.quotes]));
      setQuoteErrors((now) => new Map([...now, ...batch.errors]));
    } catch (error) {
      const message = error instanceof Error ? error.message : 'The price service could not be reached';
      setQuoteErrors((now) => new Map([...now, ...wanted.map((symbol): [string, string] => [symbol, message])]));
    }
  }, [canLookUpShares]);

  const change = (id: string, changes: Partial<ReviewRow>): void => {
    setRows((now) => now.map((row) => (row.id === id ? { ...row, ...changes } : row)));
  };

  const addLine = (): void => {
    nextRowId.current += 1;
    const id = `typed-${nextRowId.current}`;
    setRows((now) => [...now, { ...emptyBulkRow(id), assetType: 'stock' }]);
  };

  const readText = (content: string): void => {
    const read = readBulkTable(content);
    if (read === null || read.rows.length === 0) {
      setReadError('Nothing here could be read as a table. Copy the lines with their headings, or choose a CSV file.');
      return;
    }
    setReadError('');
    setTable(read);
    setMapping(matchColumns(read.headings));
    setStage('columns');
  };

  const chooseFile = async (event: ChangeEvent<HTMLInputElement>): Promise<void> => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    try {
      readText(await file.text());
    } catch {
      setReadError('That file could not be opened. Save it as CSV and choose it again.');
    }
  };

  const startReview = (): void => {
    if (table === null) return;
    const read = readBulkRows(table, mapping, isUKDateFormat() ? 'DD/MM/YYYY' : 'MM/DD/YYYY');
    setRows(read.rows.map((row) => ({ ...row, assetType: row.ticker === '' ? 'other' : 'stock' })));
    setLeftOut(read.leftOut);
    setStage('review');
    void lookUp(read.rows.map((row) => row.ticker));
  };

  /** Each line with what the price service said about it, the exchange's currency over the table's. */
  const informed = useMemo(
    () =>
      rows.map((row) => {
        const quote = quotes.get(row.ticker.trim().toUpperCase());
        if (quote !== undefined) return { ...row, currency: quote.currency, name: row.name || (quote.name ?? '') };
        return row.currency === '' && row.ticker.trim() !== '' ? { ...row, currency: sharedCurrency } : row;
      }),
    [rows, quotes, sharedCurrency]
  );

  // The published rate for the day each foreign holding was bought, offered
  // and never insisted on: a broker's own rate has a margin in it.
  const wantedRates = useMemo(() => {
    const days: string[] = [];
    const currencies = new Set<string>();
    for (const row of informed) {
      const day = row.date || sharedDate;
      if (row.currency === '' || row.currency === account.currency || day === '') continue;
      currencies.add(row.currency);
      days.push(day);
    }
    if (currencies.size === 0) return '';
    const first = days.reduce((a, b) => (a < b ? a : b));
    return `${first}|${[account.currency, ...currencies].sort().join(',')}`;
  }, [informed, sharedDate, account.currency]);

  useEffect(() => {
    if (wantedRates === '') return;
    let live = true;
    const [first, currencies] = wantedRates.split('|');
    void getHistoricalRates(currencies.split(','), middayOf(first), new Date())
      .then((found) => {
        if (live) setRates({ wanted: wantedRates, table: found });
      })
      .catch(() => {
        // The rate is typed instead: the line asks for it.
        if (live) setRates({ wanted: wantedRates, table: null });
      });
    return () => {
      live = false;
    };
  }, [wantedRates]);

  const publishedRate = (row: BulkRow): string => {
    const day = row.date || sharedDate;
    if (rates?.table == null || day === '') return '';
    const from = rates.table.rateOn(middayOf(day), row.currency);
    const to = rates.table.rateOn(middayOf(day), account.currency);
    return !from || !to ? '' : rateToDisplayString(toDecimal(to).dividedBy(toDecimal(from)));
  };

  const held = useMemo(
    () => new Set([...holdings.map((holding) => holding.symbol.toUpperCase()), ...savedSymbols]),
    [holdings, savedSymbols]
  );
  const repeated = useMemo(() => repeatedSymbols(informed), [informed]);

  const checked = informed.map((row) => {
    const ticker = row.ticker.trim().toUpperCase();
    const quote = quotes.get(ticker);
    const lookupFailure = quote === undefined ? quoteErrors.get(ticker) : undefined;
    const offeredRate =
      row.currency !== '' && row.currency !== account.currency ? publishedRate(row) : '';
    const isChecking =
      canLookUpShares && ticker !== '' && hasLivePrice(ticker) && quote === undefined && lookupFailure === undefined;
    const check: BulkCheck = isChecking
      ? { ok: false, problem: 'Looking up the ticker…' }
      : checkBulkRow(
          { ...row, rate: row.rate || offeredRate },
          { accountCurrency: account.currency, sharedDate, held, repeated }
        );
    const stated = parseUnitPriceInput(row.price);
    const priceWarning =
      quote !== undefined && stated !== null && stated > 0 && pricesDisagree(toDecimal(stated), quote.price)
        ? `Your table says ${formatUnitPrice(toDecimal(stated), quote.currency)} and the live price is ${formatUnitPrice(quote.price, quote.currency)}. Check this is the right one.`
        : null;
    return { row, quote, lookupFailure, offeredRate, check, isChecking, priceWarning };
  });

  const ready = checked.flatMap(({ row, quote, offeredRate, check }) =>
    check.ok ? [{ row, quote, rateIsPublished: row.rate === '' && offeredRate !== '', holding: check.holding }] : []
  );
  const readyCost = ready.reduce((sum, { holding }) => sum.plus(holding.cost), toDecimal(0));
  const funding = fundingAccounts.find((candidate) => candidate.id === fundingId) ?? null;
  const shown = onlyUnready ? checked.filter(({ check, row }) => !check.ok || failures.has(row.id)) : checked;
  /** Two or more lines waiting on the same answer are asked for it once, above them. */
  const asksSharedCurrency = sharedCurrency !== '' || checked.filter(({ row, isChecking }) =>
    !isChecking && row.ticker.trim() !== '' && row.currency === '').length > 1;
  const anyStatedPrice = rows.some((row) => row.price !== '');

  const purchaseOf = (holding: BulkHolding, rateIsPublished: boolean): PurchaseDetails => ({
    // The cost is all in, so there are no charges left to add to it.
    charges: toDecimal(0),
    fundingAccountId: funding?.id ?? null,
    totalPaid: funding === null ? null : holding.cost,
    accountCost: holding.cost,
    date: ledgerDate(holding.date),
    fx: holding.rate === null
      ? null
      : {
          rate: holding.rate,
          from: holding.currency,
          to: account.currency,
          source: rateIsPublished ? 'api' : 'manual',
          asOf: ledgerDate(holding.date)
        }
  });

  const saveReady = async (): Promise<void> => {
    const run = ready;
    if (run.length === 0) return;
    stopRequested.current = false;
    setHasSaved(true);
    setFailures(new Map());
    setProgress({ done: 0, of: run.length });
    const nowHeld: string[] = [];
    for (const [index, { row, quote, rateIsPublished, holding }] of run.entries()) {
      if (stopRequested.current) break;
      let isIn = true;
      try {
        const ownCost = holding.rate === null ? holding.cost : holding.cost.dividedBy(holding.rate);
        await onSave(
          {
            symbol: holding.symbol,
            name: holding.name,
            quantity: holding.units,
            averageCost: ownCost.dividedBy(holding.units),
            currency: holding.currency,
            assetType: row.assetType
          },
          purchaseOf(holding, rateIsPublished)
        );
        // A holding with no live price would sit at its cost until revalued.
        if (holding.price !== null && quote === undefined) {
          try {
            await dataPort.recordInvestmentPrice({
              symbol: holding.symbol,
              date: pricesOn,
              price: holding.price.toString(),
              currency: holding.currency
            });
          } catch {
            setNotes((now) => [
              ...now,
              `${holding.name}: added, but its price now was not saved. Open it and use Revalue.`
            ]);
          }
        }
      } catch (error) {
        const message = error instanceof Error ? error.message : 'That could not be saved.';
        if (error instanceof HoldingPartlySavedError) {
          setNotes((now) => [...now, `${holding.name}: ${message}`]);
        } else {
          isIn = false;
          setFailures((now) => new Map(now).set(row.id, message));
        }
      }
      if (isIn) {
        nowHeld.push(holding.symbol);
        setRows((now) => now.filter((candidate) => candidate.id !== row.id));
        setSavedCount((count) => count + 1);
        setSavedSymbols((now) => new Set(now).add(holding.symbol));
      }
      setProgress({ done: index + 1, of: run.length });
    }
    setProgress(null);
    if (nowHeld.length > 0) onSaved(nowHeld);
  };

  const finished = stage === 'review' && rows.length === 0 && savedCount > 0;
  const mappingReady =
    mapping.units !== undefined && (mapping.name !== undefined || mapping.ticker !== undefined);

  return (
    <Modal
      isOpen
      onClose={isSaving ? () => undefined : onClose}
      showCloseButton={!isSaving}
      // A long list is not lost to a stray click beside it.
      closeOnBackdrop={false}
      title={`Add several holdings to ${account.name}`}
      size="2xl"
    >
      <ModalBody>
        {stage === 'paste' && (
          <div className="space-y-4">
            <p className="text-sm text-gray-700 dark:text-gray-300">
              Copy the lines from your spreadsheet or statement, headings included, and paste them
              here. Each line needs a name or ticker, the units and what it cost. You check every
              line before anything is saved.
            </p>
            <textarea
              value={text}
              onChange={(event) => setText(event.target.value)}
              rows={10}
              spellCheck={false}
              aria-label="Lines copied from a spreadsheet or statement"
              placeholder={'Name\tTicker\tUnits\tTotal cost\tDate bought'}
              className={`${inputClass} font-mono`}
            />
            {readError && (
              <p role="alert" className="text-sm text-red-700 dark:text-red-400">{readError}</p>
            )}
            <div className="flex flex-wrap items-center gap-4">
              <label className={`${secondaryButton} cursor-pointer`}>
                Choose a CSV file
                <input type="file" accept=".csv,.tsv,.txt,text/csv" className="sr-only" onChange={(event) => void chooseFile(event)} />
              </label>
              <button
                type="button"
                className={quietButton}
                onClick={() => {
                  addLine();
                  setStage('review');
                }}
              >
                Type them in instead
              </button>
            </div>
          </div>
        )}

        {stage === 'columns' && table !== null && (
          <div className="space-y-4">
            <p className="text-sm text-gray-700 dark:text-gray-300">
              {countWithNoun(table.rows.length, 'line')} read. Check which column is which. Costs are
              read as {account.currency}.
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {BULK_FIELDS.map((field) => (
                <label key={field} className="block">
                  <span className={labelClass}>{FIELD_LABELS[field]}</span>
                  <select
                    value={mapping[field] ?? ''}
                    onChange={(event) => {
                      const { value } = event.target;
                      setMapping((now) => ({ ...now, [field]: value === '' ? undefined : Number(value) }));
                    }}
                    className={inputClass}
                  >
                    <option value="">Not in this table</option>
                    {table.headings.map((heading, index) => (
                      <option key={index} value={index}>
                        {heading || `Column ${index + 1}`}
                      </option>
                    ))}
                  </select>
                </label>
              ))}
            </div>
            {!mappingReady && (
              <p className="text-sm text-amber-700 dark:text-amber-300">
                Choose the units, and either the name or the ticker, to go on.
              </p>
            )}
          </div>
        )}

        {stage === 'review' && (
          <div className="space-y-4">
            {savedCount > 0 && (
              <p role="status" className="text-sm font-medium text-gray-900 dark:text-white">
                {countWithNoun(savedCount, 'holding')} added.
              </p>
            )}
            {notes.length > 0 && (
              <ul role="alert" className="rounded-lg bg-amber-50 dark:bg-amber-900/20 border border-amber-300 dark:border-amber-700 p-3 space-y-1 text-sm text-gray-800 dark:text-gray-200">
                {notes.map((note, index) => <li key={index}>{note}</li>)}
              </ul>
            )}

            {!finished && (
              <>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                  <div>
                    <label className={labelClass} htmlFor="bulk-shared-date">Bought on, for lines with no date</label>
                    <DatePicker id="bulk-shared-date" value={sharedDate} onChange={setSharedDate} max={todayIsoDay()} usePortal className={dateClass} />
                  </div>
                  {anyStatedPrice && (
                    <div>
                      <label className={labelClass} htmlFor="bulk-prices-on">The prices are from</label>
                      <DatePicker id="bulk-prices-on" value={pricesOn} onChange={setPricesOn} max={todayIsoDay()} usePortal className={dateClass} />
                    </div>
                  )}
                  {asksSharedCurrency && (
                    <label className="block">
                      <span className={labelClass}>Priced in, for tickers with no currency</span>
                      <select value={sharedCurrency} onChange={(event) => setSharedCurrency(event.target.value)} className={inputClass}>
                        <option value="">Choose a currency</option>
                        {supportedCurrencies.map((option) => (
                          <option key={option.code} value={option.code}>{option.code}: {option.name}</option>
                        ))}
                      </select>
                    </label>
                  )}
                  {fundingAccounts.length > 0 && (
                    <label className="block">
                      <span className={labelClass}>Paid from</span>
                      <select value={fundingId} onChange={(event) => setFundingId(event.target.value)} className={inputClass}>
                        <option value="">No money moves: I already held these</option>
                        {fundingAccounts.map((candidate) => (
                          <option key={candidate.id} value={candidate.id}>{candidate.name}</option>
                        ))}
                      </select>
                    </label>
                  )}
                </div>

                {leftOut.length > 0 && (
                  <details className="text-sm text-gray-600 dark:text-gray-300">
                    <summary className="cursor-pointer">
                      {countWithNoun(leftOut.length, 'line')} left out for having no units
                    </summary>
                    <ul className="mt-1 list-disc pl-5">
                      {leftOut.map((line, index) => <li key={index}>{line}</li>)}
                    </ul>
                  </details>
                )}

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-sm text-gray-900 dark:text-white">
                    {formatCount(ready.length)} of {countWithNoun(rows.length, 'line')} ready, costing{' '}
                    <strong>{formatCurrency(readyCost, account.currency)}</strong>
                    {funding === null ? '' : `, to be taken from ${funding.name}`}.
                  </p>
                  <label className="flex items-center gap-2 text-sm text-gray-700 dark:text-gray-300">
                    <input type="checkbox" checked={onlyUnready} onChange={(event) => setOnlyUnready(event.target.checked)} />
                    Only lines that need something
                  </label>
                </div>
              </>
            )}

            <ul className="space-y-3">
              {shown.map(({ row, quote, lookupFailure, offeredRate, check, priceWarning }) => {
                const called = row.name || row.ticker || 'this line';
                const failure = failures.get(row.id);
                const foreign = row.currency !== '' && row.currency !== account.currency;
                return (
                  <li key={row.id} className="rounded-lg border border-gray-200 dark:border-gray-700 p-3">
                    <fieldset disabled={isSaving} aria-label={called} className="space-y-2">
                      <div className="grid grid-cols-2 md:grid-cols-12 gap-2">
                        <label className="col-span-2 md:col-span-6">
                          <span className={labelClass}>Name</span>
                          <input type="text" value={row.name} onChange={(event) => change(row.id, { name: event.target.value })} className={inputClass} />
                        </label>
                        <label className="md:col-span-3">
                          <span className={labelClass}>Ticker, if it has one</span>
                          <input
                            type="text"
                            value={row.ticker}
                            spellCheck={false}
                            autoCapitalize="characters"
                            onChange={(event) => change(row.id, { ticker: event.target.value.toUpperCase() })}
                            onBlur={() => void lookUp([row.ticker])}
                            className={inputClass}
                          />
                        </label>
                        <label className="md:col-span-3">
                          <span className={labelClass}>Type</span>
                          <select
                            value={row.assetType}
                            onChange={(event) => {
                              const type = INVESTMENT_ASSET_TYPES.find((candidate) => candidate === event.target.value);
                              if (type !== undefined) change(row.id, { assetType: type });
                            }}
                            className={inputClass}
                          >
                            {INVESTMENT_ASSET_TYPES.map((type) => (
                              <option key={type} value={type}>{ASSET_TYPE_LABELS[type]}</option>
                            ))}
                          </select>
                        </label>
                        <label className="md:col-span-3">
                          <span className={labelClass}>Units</span>
                          <input type="text" inputMode="decimal" value={row.units} onChange={(event) => change(row.id, { units: event.target.value })} className={inputClass} />
                        </label>
                        <label className="md:col-span-3">
                          <span className={labelClass}>Total cost ({account.currency})</span>
                          <MoneyInput value={row.cost} onChange={(cost) => change(row.id, { cost })} className={inputClass} />
                        </label>
                        <div className="col-span-2 md:col-span-3">
                          <span className={labelClass}>Bought</span>
                          <DatePicker
                            value={row.date || (row.unreadDate === '' ? sharedDate : '')}
                            onChange={(date) => change(row.id, { date, unreadDate: '' })}
                            max={todayIsoDay()}
                            usePortal
                            className={dateClass}
                            aria-label={`Date ${called} was bought`}
                          />
                        </div>
                        <label className="col-span-2 md:col-span-3">
                          <span className={labelClass}>
                            Price now{row.currency === '' ? '' : ` (${row.currency})`}
                          </span>
                          <input type="text" inputMode="decimal" value={row.price} placeholder="Optional" onChange={(event) => change(row.id, { price: event.target.value })} className={inputClass} />
                        </label>
                        {/* The exchange says what a found ticker is priced in. */}
                        {quote === undefined && (
                          <label className="col-span-2 md:col-span-6">
                            <span className={labelClass}>Priced in</span>
                            <select
                              value={row.currency || (row.ticker.trim() === '' ? account.currency : '')}
                              onChange={(event) => change(row.id, { currency: event.target.value, rate: '' })}
                              className={inputClass}
                            >
                              <option value="">Choose a currency</option>
                              {supportedCurrencies.map((option) => (
                                <option key={option.code} value={option.code}>{option.code}: {option.name}</option>
                              ))}
                            </select>
                          </label>
                        )}
                        {foreign && (
                          <label className="col-span-2 md:col-span-6">
                            <span className={labelClass}>
                              1 {row.currency} in {account.currency}
                              {offeredRate === '' ? '' : `, published ${rateToDisplayString(offeredRate)}`}
                            </span>
                            <input
                              type="text"
                              inputMode="decimal"
                              value={row.rate}
                              placeholder={offeredRate || 'The rate you paid'}
                              onChange={(event) => change(row.id, { rate: event.target.value })}
                              className={inputClass}
                            />
                          </label>
                        )}
                      </div>

                      {findingId === row.id && (
                        <StockSymbolSearch
                          autoFocus
                          initialQuery={row.code || row.name}
                          onSelect={(symbol, match) => {
                            change(row.id, {
                              ticker: symbol.toUpperCase(),
                              name: row.name || match.name,
                              assetType: assetTypeFromLookup(match.type),
                              rate: ''
                            });
                            setFindingId(null);
                            void lookUp([symbol]);
                          }}
                        />
                      )}

                      <div className="flex flex-wrap items-start justify-between gap-2 text-sm">
                        <div className="space-y-0.5">
                          {failure !== undefined && <p role="alert" className="text-red-700 dark:text-red-400">{failure}</p>}
                          {!check.ok && <p className="text-amber-700 dark:text-amber-300">{check.problem}</p>}
                          {priceWarning !== null && <p className="text-amber-700 dark:text-amber-300">{priceWarning}</p>}
                          {quote !== undefined && (
                            <p className="text-gray-600 dark:text-gray-300">
                              Found: {quote.name ?? quote.symbol}, {formatUnitPrice(quote.price, quote.currency)} on {formatShortDate(quote.asOf)}
                            </p>
                          )}
                          {lookupFailure !== undefined && (
                            <p className="text-gray-600 dark:text-gray-300">{lookupFailure.replace(/\.$/, '')}. It can still be added; check the ticker is right.</p>
                          )}
                          {check.ok && (row.ticker.trim() === '' || !canLookUpShares) && (
                            <p className="text-gray-600 dark:text-gray-300">
                              {canLookUpShares && hasLivePrice(bulkSymbol(row))
                                ? `This name looks like a ticker, so ${bulkSymbol(row)} will be looked up. Add a word to it if that is wrong.`
                                : 'No live price: you set its price.'}
                            </p>
                          )}
                        </div>
                        <div className="flex gap-4">
                          {canLookUpShares && (
                            <button
                              type="button"
                              className={quietButton}
                              aria-expanded={findingId === row.id}
                              aria-label={`Find the ticker for ${called}`}
                              onClick={() => setFindingId(findingId === row.id ? null : row.id)}
                            >
                              Find ticker
                            </button>
                          )}
                          <button
                            type="button"
                            className={quietButton}
                            aria-label={`Take ${called} off this list`}
                            onClick={() => setRows((now) => now.filter((candidate) => candidate.id !== row.id))}
                          >
                            Remove
                          </button>
                        </div>
                      </div>
                    </fieldset>
                  </li>
                );
              })}
            </ul>
            {!finished && (
              <button type="button" className={quietButton} onClick={addLine} disabled={isSaving}>
                Add a line
              </button>
            )}
          </div>
        )}
      </ModalBody>

      <ModalFooter>
        <div className="flex flex-wrap items-center justify-end gap-3 w-full">
          {isSaving ? (
            <>
              <span role="status" className="text-sm text-gray-700 dark:text-gray-300">
                Saving {formatCount(progress.done)} of {formatCount(progress.of)}…
              </span>
              <button type="button" className={secondaryButton} onClick={() => { stopRequested.current = true; }}>
                Stop after this one
              </button>
            </>
          ) : (
            <>
              <button type="button" className={secondaryButton} onClick={onClose}>
                {savedCount > 0 ? 'Close' : 'Cancel'}
              </button>
              {stage === 'columns' && (
                <button type="button" className={secondaryButton} onClick={() => setStage('paste')}>Back</button>
              )}
              {stage === 'paste' && (
                <button type="button" className={primaryButton} disabled={text.trim() === ''} onClick={() => readText(text)}>
                  Continue
                </button>
              )}
              {stage === 'columns' && (
                <button type="button" className={primaryButton} disabled={!mappingReady} onClick={startReview}>
                  Check the lines
                </button>
              )}
              {stage === 'review' && !finished && (
                <button type="button" className={primaryButton} disabled={ready.length === 0} onClick={() => void saveReady()}>
                  Add {countWithNoun(ready.length, 'holding')}
                </button>
              )}
            </>
          )}
        </div>
      </ModalFooter>
    </Modal>
  );
}
