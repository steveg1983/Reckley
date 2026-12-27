/**
 * One holding's register — the Microsoft Money shape, derived live.
 *
 * Opened by clicking a holding on the Portfolio tab. TWO derivations, one
 * choice (slice 4): when the holding's (account, symbol) has EVENTS — a buy
 * recorded at creation, imported history, later trades — the register is
 * buildSecurityRegister over them, drawn by the same SecurityRegisterTable
 * the history modal uses, so a live holding and an imported story can never
 * disagree about a trade. The valuation module makes the same choice
 * (events over the holding row), and the register must agree with what net
 * worth counts. Without events — holdings from before the event lane — the
 * original constant-quantity derivation stands, exactly as before.
 *
 * Revalue is the register's one write: the owner types a price, it files as
 * MANUAL provenance — the strongest, overwriting its day — and everything
 * reloads so the new line lands where it will always land. The snapshot on
 * the holding row follows only when the typed date is the newest.
 *
 * DIVIDENDS AND SPLITS (owner's rulings, 1 Dec 2026; built 4 Dec). A
 * dividend asks each time whether it came as cash or as new shares, starting
 * on what this holding did last. A split asks for its ratio. The page does
 * the writing; this form only collects.
 *
 * A SHARE PRICED ABROAD (owner, 26 Dec 2026: "Buy more" was missing on every
 * one). Its price is in its own currency and the money that moves is the
 * account's, so its forms ask for both, as the contract note gives both, and
 * say the rate the two come to. Nothing is converted for the person.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { dataPort } from '@data';
import { useApp } from '../contexts/AppContextSupabase';
import { quietly } from '../utils/quietActivity';
import { tradeDateCompanions } from '../services/investments/tradeDateCompanions';
import { refoldPosition } from '../services/investments/refoldPosition';
import { holdingDividends, type DividendChoice } from '../services/investments/dividends';
import { holdingLabel } from '../services/investments/holdingLabel';
import { inOwnCurrency, tradeMoney } from '../services/investments/foreignTrade';
import { priceInMoney } from '../services/investments/priceConversion';
import { usePriceRates } from '../hooks/usePriceRates';
import { useFxQuote } from '../hooks/useFxQuote';
import { priceAfterSplitRemoved, readSplitRatio, splitOutcome, type SplitRatio } from '../services/investments/shareSplit';
import { Modal, ModalBody } from './common/Modal';
import DatePicker from './common/DatePicker';
import { buildHoldingRegister, type HoldingPricePoint } from '../services/investments/holdingRegister';
import { buildSecurityRegister } from '../services/investments/securityRegister';
import SecurityRegisterTable from './SecurityRegisterTable';
import { REGISTER_LAYOUT } from './registerTableLayout';
import type { InvestmentEvent } from '../services/investments/events';
import type { InvestmentHolding } from '../services/investments/holding';
import { formatCurrency, formatUnitPrice } from '../utils/currency-decimal';
import { toDecimal, type DecimalInstance } from '../utils/decimal';
import { FUTURE_DATE_MESSAGE, isAfterToday, todayIsoDay } from '../utils/futureDate';
import { formatShortDate } from '../utils/dateFormatter';
import { formatCount } from '../utils/localeFormat';
import { ledgerDate } from '../utils/dayKey';
import { describeRate } from '../utils/fx';

/** A live buy, as the register's form collects it (slice 4). */
export interface LiveBuyDetails {
  quantity: DecimalInstance;
  /** Per unit, in the security's own currency, as the charges are. */
  price: DecimalInstance;
  charges: DecimalInstance;
  /** What was paid in the ACCOUNT's money; null when the two are the same. */
  accountTotal: DecimalInstance | null;
  date: Date;
  /** null: just record — no cash leg. */
  fundingAccountId: string | null;
}

/** A live sale. */
export interface LiveSellDetails {
  quantity: DecimalInstance;
  price: DecimalInstance;
  fees: DecimalInstance;
  /** What was received in the ACCOUNT's money; null when the two are the same. */
  accountTotal: DecimalInstance | null;
  date: Date;
  /** null: just record — no cash leg. */
  destinationAccountId: string | null;
}

/** A dividend, as the register's form collects it. */
export interface LiveDividendDetails {
  choice: DividendChoice;
  /** Cash: what was paid. Shares: what the new shares cost in total. The account's money. */
  amount: DecimalInstance;
  /** Shares only, and only when priced abroad: the same cost in the security's currency. */
  ownCost: DecimalInstance | null;
  /** Shares only: how many were added. */
  quantity: DecimalInstance | null;
  date: Date;
  /** Tax taken off before it was paid, on top of `amount`. Zero for none. */
  tax: DecimalInstance;
  /** Shares only: cash that was left over once they were bought. Zero for none. */
  leftover: DecimalInstance;
  /** Where any cash was paid: the dividend's own, or what was left over. */
  paidIntoAccountId: string | null;
}

/** A share split or consolidation. */
export interface LiveSplitDetails {
  ratio: SplitRatio;
  date: Date;
  /** The piece of a share left over, when it was paid out in cash. */
  partShare: { quantity: DecimalInstance; cash: DecimalInstance; paidIntoAccountId: string | null } | null;
}

export interface SplitRecorded {
  /** Which portfolios it reached. */
  said: string;
  /** Nothing is held any more: the part share was all there was. */
  fullySold: boolean;
}

interface HoldingRegisterModalProps {
  holding: InvestmentHolding;
  onClose: () => void;
  /** The snapshot may have moved (a newest-date revalue) — the page re-reads. */
  onPricesChanged: () => void;
  /** The portfolio's currency: what its money, and its events, are in. */
  accountCurrency?: string;
  /** The portfolio's own nested cash, for Paid from / Proceeds to. */
  fundingAccounts?: ReadonlyArray<{ id: string; name: string }>;
  onBuyMore?: (trade: LiveBuyDetails) => Promise<void>;
  /** Resolves true when the position is fully sold — the page closes this. */
  onSell?: (trade: LiveSellDetails) => Promise<boolean>;
  onDividend?: (dividend: LiveDividendDetails) => Promise<void>;
  onSplit?: (split: LiveSplitDetails) => Promise<SplitRecorded>;
  /** The portfolio itself, as somewhere a cash dividend can be paid. */
  portfolioAccount?: { id: string; name: string };
  /** How many OTHER portfolios hold this security: a split reaches them too. */
  alsoHeldIn?: number;
}

const SOURCE_WORD: Record<HoldingPricePoint['source'] | 'purchase', string> = {
  purchase: 'Buy',
  quote: 'Revaluation — quoted',
  manual: 'Revaluation — you set this',
  trade: 'Revaluation — from a trade',
  import: 'Revaluation — imported'
};

/**
 * The person's own day, from the one rule every dated entry asks
 * (utils/futureDate). This was toISOString()'s UTC day, which in British
 * Summer Time is yesterday from midnight until one in the morning: a trade
 * done then was refused as "in the future" and the default date was a day out.
 */
const today = (): string => todayIsoDay();

export default function HoldingRegisterModal({
  holding,
  onClose,
  onPricesChanged,
  accountCurrency,
  fundingAccounts = [],
  onBuyMore,
  onSell,
  onDividend,
  onSplit,
  portfolioAccount,
  alsoHeldIn = 0
}: HoldingRegisterModalProps): React.JSX.Element {
  const [series, setSeries] = useState<HoldingPricePoint[] | null>(null);
  const [events, setEvents] = useState<InvestmentEvent[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [revaluePrice, setRevaluePrice] = useState('');
  const [revalueDate, setRevalueDate] = useState(today());
  const [isSaving, setIsSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  /** Which action form is open: Revalue always exists; trades when offered. */
  const [mode, setMode] = useState<'revalue' | 'buy' | 'sell' | 'dividend' | 'split'>('revalue');
  /** Null until the person chooses: the form then starts on what this holding did last. */
  const [dividendChoice, setDividendChoice] = useState<DividendChoice | null>(null);
  const [dividendAmount, setDividendAmount] = useState('');
  const [dividendUnits, setDividendUnits] = useState('');
  /** '' = the first place offered (the portfolio's cash, else the portfolio). */
  const [dividendPaidInto, setDividendPaidInto] = useState('');
  const [dividendTax, setDividendTax] = useState('');
  const [dividendLeftover, setDividendLeftover] = useState('');
  const [partShareCash, setPartShareCash] = useState('');
  const [splitTo, setSplitTo] = useState('');
  const [splitFrom, setSplitFrom] = useState('');
  const [tradeQty, setTradeQty] = useState('');
  const [tradePrice, setTradePrice] = useState('');
  const [tradeCosts, setTradeCosts] = useState('');
  const [tradeDate, setTradeDate] = useState(today());
  /** '' = just record, no cash leg; otherwise the sleeve's account id. */
  const [tradeCashId, setTradeCashId] = useState('');
  /**
   * WHICH FIGURE THE CONTRACT NOTE GIVES (owner, 30 Aug, an hour after the
   * same choice landed on Add a holding: "Have we added the ability to do
   * the total cost for 'buying more' or 'selling'?"). In total mode the
   * price derives from total ÷ units — unrounded, so units × price returns
   * the typed total to the penny — and the Charges/Fees box disappears: a
   * total already contains them, one or the other. A share priced abroad is
   * always asked for its unit price: its total is asked for beside it, in the
   * account's money.
   */
  const [tradeEntryMode, setTradeEntryMode] = useState<'unit' | 'total'>('unit');
  const [tradeTotal, setTradeTotal] = useState('');
  /** Priced abroad: what moved, in the account's money. */
  /** What the person typed, or null while the box shows the figure worked out for them. */
  const [typedAccountTotal, setTypedAccountTotal] = useState<string | null>(null);
  const [dividendUnitPrice, setDividendUnitPrice] = useState('');

  const canTrade = onBuyMore !== undefined || onSell !== undefined;
  const accountMoney = accountCurrency ?? holding.currency;
  const pricedAbroad = accountMoney !== holding.currency;
  const entryMode = pricedAbroad ? 'unit' : tradeEntryMode;

  const load = useCallback(async (): Promise<void> => {
    try {
      const [prices, accountEvents] = await Promise.all([
        dataPort.listInvestmentPrices(holding.symbol),
        holding.accountId === null
          ? Promise.resolve([] as InvestmentEvent[])
          : dataPort.listInvestmentEvents(holding.accountId)
      ]);
      setSeries(prices);
      setEvents(accountEvents.filter((event) => event.symbol === holding.symbol));
      setLoadError(null);
    } catch (error) {
      setLoadError(error instanceof Error ? error.message : 'The price history could not be read.');
    }
  }, [holding.accountId, holding.symbol]);

  useEffect(() => {
    void load();
  }, [load]);

  /**
   * MOVING A TRADE'S DATE (owner, 30 Aug: a buy recorded on the wrong day
   * could only be fixed by deleting the whole holding). Three records move
   * as one act: the event (and its trade-implied price) through the port,
   * and the register rows that carry the trade's money — found by
   * tradeDateCompanions at the OLD date. A row the owner already redated by
   * hand matches nothing, and the outcome says so rather than guessing.
   */
  const { transactions, transactionSplits, updateTransaction, deleteTransaction } = useApp();
  const [movingEventId, setMovingEventId] = useState<string | null>(null);
  const [moveDate, setMoveDate] = useState('');
  const [moveNote, setMoveNote] = useState<string | null>(null);

  const beginMove = useCallback((eventId: string, currentDate: string): void => {
    setMovingEventId(eventId);
    setMoveDate(currentDate);
    setMoveNote(null);
    setSaveError(null);
  }, []);

  const submitMove = useCallback(async (): Promise<void> => {
    if (movingEventId === null) return;
    const event = events?.find((candidate) => candidate.id === movingEventId) ?? null;
    if (event === null) return;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(moveDate)) {
      setSaveError('Pick the day this trade actually happened.');
      return;
    }
    // Moving a trade re-dates its register rows, which are transactions: the
    // shared rule and its sentence (owner, 1 to 2 Dec 2026).
    if (isAfterToday(moveDate, today())) {
      setSaveError(FUTURE_DATE_MESSAGE);
      return;
    }
    if (moveDate === event.date) {
      setMovingEventId(null);
      return;
    }
    setIsSaving(true);
    setSaveError(null);
    try {
      await dataPort.moveInvestmentEventDate(movingEventId, moveDate);
      const companions = tradeDateCompanions(
        { date: event.date, kind: event.kind, quantity: event.quantity, symbol: event.symbol },
        transactions
      );
      for (const id of companions) {
        await updateTransaction(id, { date: ledgerDate(moveDate) });
      }
      setMoveNote(
        companions.length > 0
          ? `Moved, with ${companions.length} register row${companions.length === 1 ? '' : 's'}.`
          : 'The trade moved. No register row was found on its old date — if you had already ' +
            'redated one by hand, it was left as you put it.'
      );
      setMovingEventId(null);
      await load();
      onPricesChanged();
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : 'The trade could not be moved.');
    } finally {
      setIsSaving(false);
    }
  }, [events, load, moveDate, movingEventId, onPricesChanged, transactions, updateTransaction]);

  /**
   * DELETING A TRADE (owner, 30 Aug: a buy recorded against the wrong fund
   * — "my only option is to 'sell some' but I dont want to do that, I want
   * to delete it"). Deletion says the trade never happened, which is a
   * different sentence from a sale: nothing is realised, and everything the
   * trade wrote goes with it — the event, its implied price (the port keeps
   * it only while a same-day sibling still asserts it), the register rows
   * that carried its money, and the holding row's pooled figures, re-derived
   * from the trades that survive. Two refusals stand in front of it: the
   * position's only trade (delete the holding itself instead), and a
   * deletion that would leave the pool sold out — a history that cannot
   * fold is not a history to write.
   */
  const [deletingEventId, setDeletingEventId] = useState<string | null>(null);

  const beginDelete = useCallback((eventId: string): void => {
    setSaveError(null);
    setMoveNote(null);
    if (events !== null && events.length === 1) {
      setSaveError(
        'This is the position\u2019s only trade \u2014 delete the holding itself instead, from the Portfolio tab.'
      );
      return;
    }
    setDeletingEventId(eventId);
  }, [events]);

  /** What is being deleted decides the sentence that asks. */
  const deletingKind = events?.find((candidate) => candidate.id === deletingEventId)?.kind ?? null;

  const submitDelete = useCallback(async (): Promise<void> => {
    if (deletingEventId === null || events === null) return;
    const event = events.find((candidate) => candidate.id === deletingEventId) ?? null;
    if (event === null) return;
    // The holding row keeps its cost in the security's own currency; the
    // events are the account's money. Refolding needs the former.
    const eventsAbroad = event.currency !== holding.currency;
    const foldable = eventsAbroad ? inOwnCurrency(events, holding.costBasis) : events;
    if (foldable === null) {
      setSaveError(
        `What these trades cost in ${holding.currency} was not recorded, so the holding could not be ` +
        'put right without this one. Delete the holding and enter it again.'
      );
      setDeletingEventId(null);
      return;
    }
    const survivors = foldable.filter((candidate) => candidate.id !== deletingEventId);
    if (refoldPosition(survivors) === null) {
      setSaveError(
        'Deleting this trade would leave the position sold out \u2014 delete the holding itself instead.'
      );
      setDeletingEventId(null);
      return;
    }
    setIsSaving(true);
    setSaveError(null);
    try {
      const outcome = await dataPort.deleteInvestmentEvent(deletingEventId);
      const companions = tradeDateCompanions(
        { date: outcome.date, kind: outcome.kind, quantity: outcome.quantity, symbol: outcome.symbol },
        transactions
      );
      for (const id of companions) {
        await deleteTransaction(id);
      }
      const refolded = refoldPosition(survivors);
      if (refolded !== null) {
        await dataPort.updateInvestment(holding.id, {
          quantity: refolded.quantity,
          averageCost: refolded.averageCost
        });
      }
      // A deleted split takes its price correction with it (shareSplit.ts),
      // unless the security is held elsewhere, where the split still stands
      // and the price is still a price per new unit.
      let splitNote = 'Deleted. The units are back to what the other trades say.';
      if (outcome.kind === 'split' && events.some((other) => other.kind === 'sell' && other.date === event.date)) {
        splitNote += ' The sale recorded that day is still here: if it was the part share, delete it too.';
      }
      if (outcome.kind === 'split' && event.splitFrom !== null) {
        if (alsoHeldIn > 0) {
          splitNote +=
            ` ${holding.symbol} is held in ${alsoHeldIn} other portfolio${alsoHeldIn === 1 ? '' : 's'}, where the split still stands: delete it there too, then check the price.`;
        } else {
          const restored = priceAfterSplitRemoved(series ?? [], event.date, {
            to: toDecimal(event.quantity),
            from: toDecimal(event.splitFrom)
          });
          if (restored === 'later') {
            splitNote += ' The latest price is one from after the split, so revalue it.';
          } else if (restored !== null) {
            await dataPort.recordInvestmentPrice({
              symbol: holding.symbol,
              date: event.date,
              price: restored,
              currency: holding.currency
            });
            splitNote += ' The price is back to a price per old unit.';
          }
        }
      }
      setMoveNote(
        outcome.kind === 'split'
          ? splitNote
          : companions.length > 0
            ? `Deleted, with ${companions.length} register row${companions.length === 1 ? '' : 's'}. Nothing was realised \u2014 a deletion is not a sale.`
            : 'Deleted. No register row sat on its date \u2014 one you had redated by hand stays yours to remove.'
      );
      setDeletingEventId(null);
      await load();
      onPricesChanged();
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : 'The trade could not be deleted.');
    } finally {
      setIsSaving(false);
    }
  }, [alsoHeldIn, deleteTransaction, deletingEventId, events, holding.costBasis, holding.currency, holding.id, holding.symbol, load, onPricesChanged, series, transactions]);

  /**
   * The prices in the money the events are in, each at its own day's rate:
   * the reading net worth makes. One with no rate keeps its own currency, and
   * the register leaves it out and counts it.
   */
  const eventCurrency = events?.[0]?.currency ?? holding.currency;
  const position = useMemo(
    () => [{ symbol: holding.symbol, currency: eventCurrency }],
    [eventCurrency, holding.symbol]
  );
  const pricePoints = useMemo(
    () =>
      (series ?? []).map((point) => ({
        symbol: holding.symbol,
        date: point.date,
        price: point.price,
        currency: point.currency ?? eventCurrency
      })),
    [eventCurrency, holding.symbol, series]
  );
  const rates = usePriceRates(position, pricePoints);

  /** The events derivation, when the position has any — see the header. */
  const securityRegister = useMemo(() => {
    if (series === null || events === null || events.length === 0) return null;
    const inEventMoney = series.map((point) => {
      if (point.currency === undefined || point.currency === eventCurrency) return point;
      const price = priceInMoney(
        { date: point.date, price: point.price, currency: point.currency },
        eventCurrency,
        rates
      );
      return price === null ? point : { ...point, price: price.toString(), currency: eventCurrency };
    });
    return buildSecurityRegister(events, inEventMoney);
  }, [eventCurrency, events, rates, series]);

  const register = useMemo(
    () =>
      series === null || securityRegister !== null
        ? null
        : buildHoldingRegister(holding, series),
    [holding, series, securityRegister]
  );

  const revalue = useCallback(async (): Promise<void> => {
    const price = revaluePrice.trim();
    if (price === '' || Number.isNaN(Number(price)) || Number(price) < 0) {
      setSaveError('Enter the price of one unit — a plain number, 0 or more.');
      return;
    }
    // A price is not a transaction, so it keeps its own sentence; the day it
    // is measured against is the shared one.
    if (isAfterToday(revalueDate, today())) {
      setSaveError('A price cannot be dated in the future.');
      return;
    }
    setIsSaving(true);
    setSaveError(null);
    try {
      await dataPort.recordInvestmentPrice({
        symbol: holding.symbol,
        date: revalueDate,
        price,
        currency: holding.currency
      });
      setRevaluePrice('');
      await load();
      onPricesChanged();
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : 'The price could not be saved.');
    } finally {
      setIsSaving(false);
    }
  }, [holding.currency, holding.symbol, load, onPricesChanged, revalueDate, revaluePrice]);

  /** Parse a typed figure; null when it is not a plain non-negative number. */
  const parsed = (raw: string, { allowZero = true } = {}): DecimalInstance | null => {
    const text = raw.trim();
    if (text === '' || Number.isNaN(Number(text)) || Number(text) < 0) return null;
    const value = toDecimal(text);
    if (!allowZero && value.isZero()) return null;
    return value;
  };

  /**
   * What a trade priced abroad came to in the account's money. The contract
   * note is the authority, so the figure worked out here is a suggestion: the
   * box shows it until something is typed, and the form says where it is from.
   */
  const trading = pricedAbroad && (mode === 'buy' || mode === 'sell');
  const fxQuote = useFxQuote(trading ? holding.currency : null, trading ? accountMoney : null, tradeDate);
  const suggestedAccountTotal = ((): string => {
    const quantity = parsed(tradeQty, { allowZero: false });
    const price = parsed(tradePrice, { allowZero: false });
    const costs = tradeCosts.trim() === '' ? toDecimal('0') : parsed(tradeCosts);
    // The built-in table is what is left when no rate could be fetched: not
    // published for any day, so nothing is suggested from it.
    if (!trading || fxQuote.status !== 'ready' || fxQuote.source === 'fallback') return '';
    if (quantity === null || price === null || costs === null) return '';
    const gross = quantity.times(price);
    const own = mode === 'buy' ? gross.plus(costs) : gross.minus(costs);
    return own.greaterThan(0) ? own.times(fxQuote.rate).toFixed(2) : '';
  })();
  const tradeAccountTotal = typedAccountTotal ?? suggestedAccountTotal;

  const submitTrade = useCallback(async (): Promise<void> => {
    const quantity = parsed(tradeQty, { allowZero: false });
    // Total mode: the typed figure is the money that moved; the per-unit
    // price is derived and the costs are already inside it.
    const total = entryMode === 'total' ? parsed(tradeTotal) : null;
    const price =
      entryMode === 'total'
        ? total !== null && quantity !== null && !quantity.isZero()
          ? total.dividedBy(quantity)
          : null
        : parsed(tradePrice);
    const costs =
      entryMode === 'total'
        ? toDecimal('0')
        : tradeCosts.trim() === '' ? toDecimal('0') : parsed(tradeCosts);
    if (quantity === null || price === null || costs === null) {
      setSaveError(
        entryMode === 'total'
          ? 'Units and the total must be plain numbers; units above zero.'
          : 'Units, price and charges must be plain numbers; units above zero.'
      );
      return;
    }
    const accountTotal = pricedAbroad ? parsed(tradeAccountTotal, { allowZero: false }) : null;
    if (
      pricedAbroad &&
      (accountTotal === null ||
        tradeMoney({ side: mode === 'sell' ? 'sell' : 'buy', quantity, price, costs, accountTotal }) === null)
    ) {
      setSaveError(
        `Enter the price in ${holding.currency} and what was ${mode === 'sell' ? 'received' : 'paid'} ` +
        `in ${accountMoney}, both above zero. The contract note gives both.`
      );
      return;
    }
    if (mode === 'sell' && quantity.greaterThan(holding.quantity)) {
      setSaveError(`Only ${holding.quantity.toString()} units are held.`);
      return;
    }
    // A trade writes register rows (the cash leg, the opening position), so
    // it is held to the transaction rule and says its sentence.
    if (isAfterToday(tradeDate, today())) {
      setSaveError(FUTURE_DATE_MESSAGE);
      return;
    }
    setIsSaving(true);
    setSaveError(null);
    try {
      const date = ledgerDate(tradeDate);
      if (mode === 'buy' && onBuyMore) {
        await onBuyMore({
          quantity,
          price,
          charges: costs,
          accountTotal: accountTotal?.toDecimalPlaces(2) ?? null,
          date,
          fundingAccountId: tradeCashId === '' ? null : tradeCashId
        });
      } else if (mode === 'sell' && onSell) {
        const fullySold = await onSell({
          quantity,
          price,
          fees: costs,
          accountTotal: accountTotal?.toDecimalPlaces(2) ?? null,
          date,
          destinationAccountId: tradeCashId === '' ? null : tradeCashId
        });
        if (fullySold) {
          onClose();
          return;
        }
      }
      setTradeQty('');
      setTradeCosts('');
      setTradeTotal('');
      setTypedAccountTotal(null);
      await load();
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : 'The trade could not be recorded.');
    } finally {
      setIsSaving(false);
    }
  }, [accountMoney, holding.currency, holding.quantity, load, mode, onBuyMore, onClose, onSell, pricedAbroad, tradeAccountTotal, tradeCashId, tradeCosts, tradeDate, entryMode, tradePrice, tradeQty, tradeTotal]);

  /**
   * What this holding has been paid, read from the portfolio's own accounts,
   * and how it took the last one: the dividend form's starting choice.
   */
  const dividends = useMemo(
    () =>
      holdingDividends(
        holding.symbol,
        [
          ...(holding.accountId === null ? [] : [holding.accountId]),
          ...fundingAccounts.map((account) => account.id)
        ],
        transactions,
        transactionSplits
      ),
    [fundingAccounts, holding.accountId, holding.symbol, transactions, transactionSplits]
  );
  const chosenDividend: DividendChoice = dividendChoice ?? dividends.lastChoice ?? 'cash';

  /** Where a cash dividend can land: the portfolio's cash first, then the portfolio. */
  const dividendAccounts = useMemo(
    () => [...fundingAccounts, ...(portfolioAccount === undefined ? [] : [portfolioAccount])],
    [fundingAccounts, portfolioAccount]
  );

  const submitDividend = useCallback(async (): Promise<void> => {
    if (onDividend === undefined) return;
    const amount = parsed(dividendAmount, { allowZero: false });
    const quantity = chosenDividend === 'shares' ? parsed(dividendUnits, { allowZero: false }) : null;
    const unitPrice =
      chosenDividend === 'shares' && pricedAbroad ? parsed(dividendUnitPrice, { allowZero: false }) : null;
    if (
      amount === null ||
      (chosenDividend === 'shares' && (quantity === null || (pricedAbroad && unitPrice === null)))
    ) {
      setSaveError(
        chosenDividend === 'shares'
          ? pricedAbroad
            ? 'The new shares, their price and what they cost must be plain numbers above zero.'
            : 'The new shares and what they cost must be plain numbers above zero.'
          : 'The amount received must be a plain number above zero.'
      );
      return;
    }
    const tax = dividendTax.trim() === '' ? toDecimal('0') : parsed(dividendTax);
    const leftover =
      chosenDividend === 'cash' || dividendLeftover.trim() === '' ? toDecimal('0') : parsed(dividendLeftover);
    if (tax === null || leftover === null) {
      setSaveError(
        tax === null
          ? 'The tax taken off must be a plain number, or left empty.'
          : 'The cash left over must be a plain number, or left empty.'
      );
      return;
    }
    // A dividend writes a register row, so it is held to the transaction rule.
    if (isAfterToday(tradeDate, today())) {
      setSaveError(FUTURE_DATE_MESSAGE);
      return;
    }
    const paidInto = dividendPaidInto !== '' ? dividendPaidInto : dividendAccounts[0]?.id ?? null;
    setIsSaving(true);
    setSaveError(null);
    try {
      await onDividend({
        choice: chosenDividend,
        amount: amount.toDecimalPlaces(2),
        quantity,
        ownCost: quantity === null || unitPrice === null ? null : quantity.times(unitPrice),
        date: ledgerDate(tradeDate),
        tax: tax.toDecimalPlaces(2),
        leftover: leftover.toDecimalPlaces(2),
        paidIntoAccountId: chosenDividend === 'cash' || !leftover.isZero() ? paidInto : null
      });
      setDividendTax('');
      setDividendLeftover('');
      setDividendAmount('');
      setDividendUnits('');
      setDividendUnitPrice('');
      await load();
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : 'The dividend could not be recorded.');
    } finally {
      setIsSaving(false);
    }
  }, [chosenDividend, dividendAccounts, dividendAmount, dividendLeftover, dividendPaidInto, dividendTax, dividendUnitPrice, dividendUnits, load, onDividend, pricedAbroad, tradeDate]);

  const typedSplit = useMemo(
    () => (splitTo.trim() === '' || splitFrom.trim() === '' ? null : readSplitRatio(splitTo, splitFrom)),
    [splitFrom, splitTo]
  );

  /** What the typed split does to the units held on its day. */
  const typedOutcome = useMemo(
    () =>
      typedSplit === null || typedSplit.ratio === null
        ? null
        : splitOutcome(events ?? [], holding.quantity, tradeDate, typedSplit.ratio),
    [events, holding.quantity, tradeDate, typedSplit]
  );
  /**
   * Cash for the piece left over can be taken here when the share is priced in
   * the account's money. Abroad a sale needs both currencies, so Sell asks.
   */
  const asksPartShare = typedOutcome !== null && !typedOutcome.partShare.isZero() && onSell !== undefined;

  const submitSplit = useCallback(async (): Promise<void> => {
    if (onSplit === undefined) return;
    const read = readSplitRatio(splitTo, splitFrom);
    if (read.ratio === null) {
      setSaveError(read.error);
      return;
    }
    if (isAfterToday(tradeDate, today())) {
      setSaveError('A split cannot be dated in the future.');
      return;
    }
    let partShare: LiveSplitDetails['partShare'] = null;
    if (asksPartShare && !pricedAbroad && partShareCash.trim() !== '') {
      const cash = parsed(partShareCash, { allowZero: false });
      if (cash === null) {
        setSaveError('The cash for the part share must be a plain number above zero, or left empty.');
        return;
      }
      partShare = {
        quantity: typedOutcome.partShare,
        cash: cash.toDecimalPlaces(2),
        paidIntoAccountId: tradeCashId !== '' ? tradeCashId : fundingAccounts[0]?.id ?? null
      };
    }
    setIsSaving(true);
    setSaveError(null);
    try {
      const { said, fullySold } = await onSplit({ ratio: read.ratio, date: ledgerDate(tradeDate), partShare });
      if (fullySold) {
        onClose();
        return;
      }
      setSplitTo('');
      setSplitFrom('');
      setPartShareCash('');
      setMoveNote(said);
      await load();
      onPricesChanged();
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : 'The split could not be recorded.');
    } finally {
      setIsSaving(false);
    }
  }, [asksPartShare, fundingAccounts, load, onClose, onPricesChanged, onSplit, partShareCash, pricedAbroad, splitFrom, splitTo, tradeCashId, tradeDate, typedOutcome]);

  /** Total mode's derived per-unit price, said out loud once both are typed. */
  const derivedTradePrice = useMemo(() => {
    if (entryMode !== 'total') return null;
    const quantity = parsed(tradeQty, { allowZero: false });
    const total = parsed(tradeTotal);
    if (quantity === null || total === null || quantity.isZero()) return null;
    return total.dividedBy(quantity);
  }, [entryMode, tradeQty, tradeTotal]);

  /** The sale's realised preview — pooled basis, same maths the page writes. */
  const sellPreview = useMemo(() => {
    if (mode !== 'sell') return null;
    const quantity = parsed(tradeQty, { allowZero: false });
    if (quantity === null || quantity.greaterThan(holding.quantity)) return null;
    if (entryMode === 'total') {
      const total = parsed(tradeTotal);
      if (total === null) return null;
      // The typed total IS the proceeds — fees are already inside it.
      return { proceeds: total, realised: total.minus(holding.averageCost.times(quantity)) };
    }
    const price = parsed(tradePrice);
    const fees = tradeCosts.trim() === '' ? toDecimal('0') : parsed(tradeCosts);
    if (price === null || fees === null) return null;
    if (pricedAbroad) {
      const total = parsed(tradeAccountTotal, { allowZero: false });
      const pool = events === null ? null : refoldPosition(events);
      if (total === null || pool === null) return null;
      return { proceeds: total, realised: total.minus(pool.averageCost.times(quantity)) };
    }
    const proceeds = quantity.times(price).minus(fees);
    return { proceeds, realised: proceeds.minus(holding.averageCost.times(quantity)) };
  }, [events, holding.averageCost, holding.quantity, mode, pricedAbroad, tradeAccountTotal, tradeCosts, entryMode, tradePrice, tradeQty, tradeTotal]);

  /** The rate two typed amounts come to, said out loud so a slip shows. */
  const impliedRate = useMemo(() => {
    if (!pricedAbroad || (mode !== 'buy' && mode !== 'sell')) return null;
    const quantity = parsed(tradeQty, { allowZero: false });
    const price = parsed(tradePrice, { allowZero: false });
    const costs = tradeCosts.trim() === '' ? toDecimal('0') : parsed(tradeCosts);
    const accountTotal = parsed(tradeAccountTotal, { allowZero: false });
    if (quantity === null || price === null || costs === null || accountTotal === null) return null;
    return tradeMoney({ side: mode, quantity, price, costs, accountTotal })?.fxRate ?? null;
  }, [mode, pricedAbroad, tradeAccountTotal, tradeCosts, tradePrice, tradeQty]);

  const fieldClass =
    'px-3 py-2 bg-white dark:bg-gray-800 border border-gray-300/50 dark:border-gray-600/50 rounded-lg text-gray-900 dark:text-white';

  const tradeForm = (kind: 'buy' | 'sell'): React.JSX.Element => (
    <div className="mt-3">
      {/* Which figure the contract note gives — the same segmented pair Add
          a holding grew an hour earlier, worded for the trade's direction. */}
      {!pricedAbroad && (
      <>
      <span className="block text-xs text-gray-500 dark:text-gray-400 mb-1">I know the</span>
      <div className="inline-flex rounded-lg border border-line dark:border-gray-600 overflow-hidden mb-3">
        {(['unit', 'total'] as const).map((entry) => (
          <button
            key={entry}
            type="button"
            onClick={() => {
              if (entry === tradeEntryMode) return;
              setTradeEntryMode(entry);
              // A number typed as a price per unit is not a total — clear
              // rather than silently re-read it under the new meaning.
              setTradePrice('');
              setTradeTotal('');
              setSaveError(null);
            }}
            aria-pressed={tradeEntryMode === entry}
            disabled={isSaving}
            className={`px-3 py-1.5 text-sm ${
              tradeEntryMode === entry
                ? 'bg-primary-action text-on-primary-action'
                : 'text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-700'
            }`}
          >
            {entry === 'unit' ? 'Unit price' : kind === 'buy' ? 'Total cost' : 'Total received'}
          </button>
        ))}
      </div>
      </>
      )}
      <div className="flex flex-wrap items-end gap-3">
        <label className="block">
          <span className="block text-xs text-gray-500 dark:text-gray-400 mb-1">Units</span>
          <input
            type="text"
            inputMode="decimal"
            value={tradeQty}
            onChange={(e) => setTradeQty(e.target.value)}
            placeholder={kind === 'sell' ? holding.quantity.toString() : '0'}
            className={`w-28 ${fieldClass}`}
          />
        </label>
        {entryMode === 'total' ? (
          <label className="block">
            <span className="block text-xs text-gray-500 dark:text-gray-400 mb-1">
              {kind === 'buy' ? 'Total cost' : 'Total received'} ({holding.currency})
            </span>
            <input
              type="text"
              inputMode="decimal"
              value={tradeTotal}
              onChange={(e) => setTradeTotal(e.target.value)}
              placeholder="0.00"
              className={`w-32 ${fieldClass}`}
            />
          </label>
        ) : (
          <>
            <label className="block">
              <span className="block text-xs text-gray-500 dark:text-gray-400 mb-1">
                Price per unit ({holding.currency})
              </span>
              <input
                type="text"
                inputMode="decimal"
                value={tradePrice}
                onChange={(e) => setTradePrice(e.target.value)}
                placeholder="0.00"
                className={`w-32 ${fieldClass}`}
              />
            </label>
            <label className="block">
              <span className="block text-xs text-gray-500 dark:text-gray-400 mb-1">
                {kind === 'buy' ? 'Charges' : 'Fees'}{pricedAbroad ? ` (${holding.currency})` : ''}
              </span>
              <input
                type="text"
                inputMode="decimal"
                value={tradeCosts}
                onChange={(e) => setTradeCosts(e.target.value)}
                placeholder="0.00"
                className={`w-24 ${fieldClass}`}
              />
            </label>
            {pricedAbroad && (
              <label className="block">
                <span className="block text-xs text-gray-500 dark:text-gray-400 mb-1">
                  {kind === 'buy' ? 'Total paid' : 'Total received'} ({accountMoney})
                </span>
                <input
                  type="text"
                  inputMode="decimal"
                  value={tradeAccountTotal}
                  onChange={(e) => setTypedAccountTotal(e.target.value)}
                  placeholder="0.00"
                  className={`w-32 ${fieldClass}`}
                />
              </label>
            )}
          </>
        )}
        <label className="block">
          <span className="block text-xs text-gray-500 dark:text-gray-400 mb-1">On</span>
          <DatePicker
            value={tradeDate}
            onChange={setTradeDate}
            aria-label="Trade date"
            max={today()}
            className={fieldClass}
            usePortal
          />
        </label>
        <label className="block">
          <span className="block text-xs text-gray-500 dark:text-gray-400 mb-1">
            {kind === 'buy' ? 'Paid from' : 'Proceeds to'}
          </span>
          <select
            value={tradeCashId}
            onChange={(e) => setTradeCashId(e.target.value)}
            className={fieldClass}
          >
            <option value="">Just record the trade</option>
            {fundingAccounts.map((account) => (
              <option key={account.id} value={account.id}>{account.name}</option>
            ))}
          </select>
        </label>
        <button
          type="button"
          onClick={() => void submitTrade()}
          disabled={isSaving}
          className="px-4 py-2 bg-[#1a2332] text-white rounded-lg hover:bg-secondary transition-colors disabled:opacity-50"
        >
          {isSaving ? 'Saving…' : kind === 'buy' ? 'Record buy' : 'Record sale'}
        </button>
      </div>
      {typedAccountTotal === null && tradeAccountTotal !== '' && fxQuote.status === 'ready' && (
        <p className="mt-2 text-xs text-gray-500 dark:text-gray-400">
          {kind === 'buy' ? 'Total paid' : 'Total received'} is worked out from the published rate for{' '}
          {formatShortDate(fxQuote.asOf)}. Type the figure on your contract note over it.
        </p>
      )}
      {impliedRate !== null && (
        <p className="mt-2 text-xs text-gray-500 dark:text-gray-400">
          That is {describeRate(impliedRate, { from: holding.currency, to: accountMoney })}. Check it against the
          contract note.
        </p>
      )}
      {entryMode === 'total' && derivedTradePrice !== null && (
        <p className="mt-2 text-xs text-gray-500 dark:text-gray-400">
          = {formatUnitPrice(derivedTradePrice, holding.currency)} a unit
        </p>
      )}
      {kind === 'sell' && sellPreview && (
        <p className="mt-2 text-xs text-gray-500 dark:text-gray-400">
          Proceeds {formatCurrency(sellPreview.proceeds, accountMoney)} · Realised{' '}
          {formatCurrency(sellPreview.realised, accountMoney)} on the pooled cost
          {pricedAbroad ? ', which includes what the exchange rate did.' : '.'}
        </p>
      )}
      {saveError && (
        <p role="alert" className="mt-2 text-body text-red-700 dark:text-red-400">{saveError}</p>
      )}
      <p className="mt-2 text-xs text-gray-500 dark:text-gray-400">
        {kind === 'buy'
          ? 'Records the buy in this register; a chosen cash account writes the transfer too.'
          : 'Records the sale: proceeds to the chosen cash account, and the realised result as income.'}
      </p>
    </div>
  );

  const savingButtonClass =
    'px-4 py-2 bg-[#1a2332] text-white rounded-lg hover:bg-secondary transition-colors disabled:opacity-50';

  const dateField = (label: string): React.JSX.Element => (
    <label className="block">
      <span className="block text-xs text-gray-500 dark:text-gray-400 mb-1">On</span>
      <DatePicker
        value={tradeDate}
        onChange={setTradeDate}
        aria-label={label}
        max={today()}
        className={fieldClass}
        usePortal
      />
    </label>
  );

  /** An optional sum in the account's money. */
  const moneyField = (label: string, value: string, set: (value: string) => void): React.JSX.Element => (
    <label className="block">
      <span className="block text-xs text-gray-500 dark:text-gray-400 mb-1">{label} ({accountMoney})</span>
      <input
        type="text"
        inputMode="decimal"
        value={value}
        onChange={(e) => set(e.target.value)}
        placeholder="0.00"
        className={`w-32 ${fieldClass}`}
      />
    </label>
  );

  /** The whole dividend, said once something was taken off it or left over. */
  const dividendInAll = ((): string | null => {
    const amount = parsed(dividendAmount, { allowZero: false });
    const tax = parsed(dividendTax, { allowZero: false });
    const leftover = chosenDividend === 'shares' ? parsed(dividendLeftover, { allowZero: false }) : null;
    if (amount === null || (tax === null && leftover === null)) return null;
    const parts = [
      `${formatCurrency(amount, accountMoney)} ${chosenDividend === 'shares' ? 'in new shares' : 'received'}`,
      ...(leftover === null ? [] : [`${formatCurrency(leftover, accountMoney)} left over in cash`]),
      ...(tax === null ? [] : [`${formatCurrency(tax, accountMoney)} taken off as tax`])
    ];
    const whole = amount.plus(tax ?? 0).plus(leftover ?? 0);
    return `A dividend of ${formatCurrency(whole, accountMoney)}: ${parts.join(', ')}.`;
  })();

  const dividendForm = (
    <div className="mt-3">
      <span className="block text-xs text-gray-500 dark:text-gray-400 mb-1">It came as</span>
      <div className="inline-flex rounded-lg border border-line dark:border-gray-600 overflow-hidden mb-3">
        {(['cash', 'shares'] as const).map((choice) => (
          <button
            key={choice}
            type="button"
            onClick={() => { setDividendChoice(choice); setSaveError(null); }}
            aria-pressed={chosenDividend === choice}
            disabled={isSaving}
            className={`px-3 py-1.5 text-sm ${
              chosenDividend === choice
                ? 'bg-primary-action text-on-primary-action'
                : 'text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-700'
            }`}
          >
            {choice === 'cash' ? 'Cash' : 'New shares'}
          </button>
        ))}
      </div>
      <div className="flex flex-wrap items-end gap-3">
        {chosenDividend === 'shares' && (
          <label className="block">
            <span className="block text-xs text-gray-500 dark:text-gray-400 mb-1">New shares</span>
            <input
              type="text"
              inputMode="decimal"
              value={dividendUnits}
              onChange={(e) => setDividendUnits(e.target.value)}
              placeholder="0"
              className={`w-28 ${fieldClass}`}
            />
          </label>
        )}
        {chosenDividend === 'shares' && pricedAbroad && (
          <label className="block">
            <span className="block text-xs text-gray-500 dark:text-gray-400 mb-1">
              Price per share ({holding.currency})
            </span>
            <input
              type="text"
              inputMode="decimal"
              value={dividendUnitPrice}
              onChange={(e) => setDividendUnitPrice(e.target.value)}
              placeholder="0.00"
              className={`w-32 ${fieldClass}`}
            />
          </label>
        )}
        <label className="block">
          <span className="block text-xs text-gray-500 dark:text-gray-400 mb-1">
            {chosenDividend === 'shares' ? 'What they cost in total' : 'Amount received'} ({accountMoney})
          </span>
          <input
            type="text"
            inputMode="decimal"
            value={dividendAmount}
            onChange={(e) => setDividendAmount(e.target.value)}
            placeholder="0.00"
            className={`w-32 ${fieldClass}`}
          />
        </label>
        {moneyField('Tax taken off, if any', dividendTax, setDividendTax)}
        {chosenDividend === 'shares' && moneyField('Cash left over, if any', dividendLeftover, setDividendLeftover)}
        {dateField('Dividend date')}
        {(chosenDividend === 'cash' || dividendLeftover.trim() !== '') && dividendAccounts.length > 1 && (
          <label className="block">
            <span className="block text-xs text-gray-500 dark:text-gray-400 mb-1">
              {chosenDividend === 'cash' ? 'Paid into' : 'Cash paid into'}
            </span>
            <select
              value={dividendPaidInto !== '' ? dividendPaidInto : dividendAccounts[0].id}
              onChange={(e) => setDividendPaidInto(e.target.value)}
              className={fieldClass}
            >
              {dividendAccounts.map((account) => (
                <option key={account.id} value={account.id}>{account.name}</option>
              ))}
            </select>
          </label>
        )}
        <button
          type="button"
          onClick={() => void submitDividend()}
          disabled={isSaving}
          className={savingButtonClass}
        >
          {isSaving ? 'Saving…' : 'Record dividend'}
        </button>
      </div>
      {saveError && (
        <p role="alert" className="mt-2 text-body text-red-700 dark:text-red-400">{saveError}</p>
      )}
      {dividendInAll !== null && (
        <p className="mt-2 text-xs text-gray-500 dark:text-gray-400">{dividendInAll}</p>
      )}
      <p className="mt-2 text-xs text-gray-500 dark:text-gray-400">
        {chosenDividend === 'shares'
          ? dividendLeftover.trim() === ''
            ? 'Adds the shares to this holding at what they cost, and records the same amount as dividend income. Your cash is not touched.'
            : 'Adds the shares to this holding at what they cost, with the same amount as dividend income. The cash left over is recorded as dividend income where it was paid.'
          : dividendAccounts.length === 1
            ? `Recorded as dividend income in ${dividendAccounts[0].name}.`
            : 'Recorded as dividend income in the account you choose.'}
      </p>
    </div>
  );

  const splitForm = (
    <div className="mt-3">
      <div className="flex flex-wrap items-end gap-3">
        <label className="block">
          <span className="block text-xs text-gray-500 dark:text-gray-400 mb-1">New shares</span>
          <input
            type="text"
            inputMode="decimal"
            value={splitTo}
            onChange={(e) => setSplitTo(e.target.value)}
            placeholder="2"
            className={`w-24 ${fieldClass}`}
          />
        </label>
        <label className="block">
          <span className="block text-xs text-gray-500 dark:text-gray-400 mb-1">For every</span>
          <input
            type="text"
            inputMode="decimal"
            value={splitFrom}
            onChange={(e) => setSplitFrom(e.target.value)}
            placeholder="1"
            className={`w-24 ${fieldClass}`}
          />
        </label>
        {dateField('Split date')}
        {asksPartShare && !pricedAbroad && moneyField('Cash for the part share, if any', partShareCash, setPartShareCash)}
        {asksPartShare && !pricedAbroad && partShareCash.trim() !== '' && fundingAccounts.length > 1 && (
          <label className="block">
            <span className="block text-xs text-gray-500 dark:text-gray-400 mb-1">Cash paid into</span>
            <select
              value={tradeCashId !== '' ? tradeCashId : fundingAccounts[0].id}
              onChange={(e) => setTradeCashId(e.target.value)}
              className={fieldClass}
            >
              {fundingAccounts.map((account) => (
                <option key={account.id} value={account.id}>{account.name}</option>
              ))}
            </select>
          </label>
        )}
        <button
          type="button"
          onClick={() => void submitSplit()}
          disabled={isSaving}
          className={savingButtonClass}
        >
          {isSaving ? 'Saving…' : 'Record split'}
        </button>
      </div>
      {typedOutcome !== null && (
        <p className="mt-2 text-xs text-gray-500 dark:text-gray-400">
          {typedOutcome.before.toString()} units become {typedOutcome.after.toString()}.
          What they cost you does not change.
          {asksPartShare &&
            (pricedAbroad
              ? ` If the ${typedOutcome.partShare.toString()} of a share left over was paid out in cash, record the split and then sell that many units.`
              : ` If the ${typedOutcome.partShare.toString()} of a share left over was paid out in cash, enter what you received: it is recorded as a sale of that piece.`)}
        </p>
      )}
      {saveError && (
        <p role="alert" className="mt-2 text-body text-red-700 dark:text-red-400">{saveError}</p>
      )}
      <p className="mt-2 text-xs text-gray-500 dark:text-gray-400">
        A split changes how many units you hold and nothing else: no money moves and the holding
        is worth what it was. A consolidation is the same thing the other way, 1 for every 10.
        {alsoHeldIn > 0 &&
          ` ${holding.symbol} is held in ${alsoHeldIn} other portfolio${alsoHeldIn === 1 ? '' : 's'}, and the split is recorded there too.`}
      </p>
    </div>
  );

  const revalueForm = (
    <div>
      <p className="sr-only">Revalue</p>
      <div className="flex flex-wrap items-end gap-3">
        <label className="block">
          <span className="block text-xs text-gray-500 dark:text-gray-400 mb-1">
            Price per unit ({holding.currency})
          </span>
          <input
            type="text"
            inputMode="decimal"
            value={revaluePrice}
            onChange={(e) => setRevaluePrice(e.target.value)}
            placeholder="0.00"
            className="w-36 px-3 py-2 bg-white dark:bg-gray-800 border border-gray-300/50 dark:border-gray-600/50 rounded-lg text-gray-900 dark:text-white"
          />
        </label>
        <label className="block">
          <span className="block text-xs text-gray-500 dark:text-gray-400 mb-1">On</span>
          {/* The house DatePicker, not a native date input (owner, 30 Aug:
              "It seems an old version. It is not set to dark mode. I cannot
              click on the month and it change to the year"). The native
              picker is the browser's own — light-themed, month-view only,
              US-ordered — and the app's calendar exists precisely so every
              date field drills day→month→year in the app's own dress. The
              future-date guard the native max carried now lives in the
              submit, where a typed date was always able to bypass it anyway. */}
          <DatePicker
            value={revalueDate}
            onChange={setRevalueDate}
            aria-label="Price date"
            max={today()}
            className={fieldClass}
            usePortal
          />
        </label>
        <button
          type="button"
          onClick={() => void revalue()}
          disabled={isSaving}
          className="px-4 py-2 bg-[#1a2332] text-white rounded-lg hover:bg-secondary transition-colors disabled:opacity-50"
        >
          {isSaving ? 'Saving…' : 'Record price'}
        </button>
      </div>
      {saveError && (
        <p role="alert" className="mt-2 text-body text-red-700 dark:text-red-400">{saveError}</p>
      )}
      <p className="mt-2 text-xs text-gray-500 dark:text-gray-400">
        A price you set replaces that day&rsquo;s figure. The register recalculates from the series,
        so the line lands where the date puts it.
      </p>
    </div>
  );

  /** The register's actions: Revalue always; Buy more / Sell when offered. */
  const modeButton = (
    value: 'revalue' | 'buy' | 'sell' | 'dividend' | 'split',
    label: string
  ): React.JSX.Element => (
    <button
      type="button"
      onClick={() => { setMode(value); setSaveError(null); }}
      aria-pressed={mode === value}
      className={
        mode === value
          ? 'px-3 py-1.5 rounded-lg bg-[#1a2332] text-white text-body'
          : 'px-3 py-1.5 rounded-lg border border-gray-300 dark:border-gray-600 text-body text-gray-700 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-700/50 transition-colors'
      }
    >
      {label}
    </button>
  );

  const actionArea = (
    <div className="border-t border-gray-200 dark:border-gray-700 pt-4">
      <div className="flex flex-wrap items-center gap-2 mb-3">
        {modeButton('revalue', 'Revalue')}
        {canTrade && modeButton('buy', 'Buy more')}
        {canTrade && modeButton('sell', 'Sell')}
        {canTrade && onDividend !== undefined && modeButton('dividend', 'Dividend')}
        {canTrade && onSplit !== undefined && modeButton('split', 'Split')}
      </div>
      {mode === 'revalue' && revalueForm}
      {mode === 'buy' && canTrade && tradeForm('buy')}
      {mode === 'sell' && canTrade && tradeForm('sell')}
      {mode === 'dividend' && canTrade && dividendForm}
      {mode === 'split' && canTrade && splitForm}
      {dividends.count > 0 && (
        <p className="mt-3 text-xs text-gray-500 dark:text-gray-400">
          Dividends so far: {formatCurrency(dividends.total, accountMoney)} in {formatCount(dividends.count)}
          {dividends.count === 1 ? ' payment' : ' payments'}
          {dividends.reinvested.isZero()
            ? '.'
            : `, of which ${formatCurrency(dividends.reinvested, accountMoney)} was taken as new shares.`}
          {!dividends.tax.isZero() &&
            ` ${formatCurrency(dividends.tax, accountMoney)} of it was taken off as tax before it was paid.`}
        </p>
      )}
    </div>
  );

  return (
    <Modal isOpen onClose={onClose} title={`${holdingLabel(holding).title} — register`} size="xl">
      <ModalBody>
      <div className="space-y-4">
        {loadError && (
          <p role="alert" className="text-body text-red-700 dark:text-red-400">{loadError}</p>
        )}

        {register === null && securityRegister === null && !loadError && (
          <p className="text-body text-gray-500 dark:text-gray-400">Reading the price history…</p>
        )}

        {securityRegister && (
          <>
            {/* THE EVENTS' CURRENCY, not the holding's: events are account
                money, and the owner's first live FX buy printed £23,184.92
                as "$23,184.92" while this line read holding.currency. */}
            <SecurityRegisterTable
              register={securityRegister}
              currency={eventCurrency}
              symbol={holding.symbol}
              onMoveDate={beginMove}
              onDeleteEvent={beginDelete}
            />
            {deletingEventId !== null && (
              <div className="flex flex-wrap items-center gap-3 p-3 rounded-lg bg-gray-50 dark:bg-gray-700/50">
                <p className="m-0 text-sm text-gray-900 dark:text-white">
                  {deletingKind === 'split'
                    ? 'Delete this split? It never happened: the units go back to what the other trades say.'
                    : deletingKind === 'reinvest'
                      ? 'Delete this dividend? It never happened: the shares it bought and its income row go with it.'
                      : 'Delete this trade? It never happened — this is not a sale, and nothing is realised. Its register rows go with it.'}
                </p>
                <button
                  type="button"
                  onClick={() => void quietly(submitDelete)}
                  disabled={isSaving}
                  className="px-4 py-2 bg-[#1a2332] text-white rounded-lg hover:bg-secondary transition-colors disabled:opacity-50"
                >
                  {isSaving ? 'Deleting\u2026' : deletingKind === 'split' ? 'Delete the split' : deletingKind === 'reinvest' ? 'Delete the dividend' : 'Delete the trade'}
                </button>
                <button
                  type="button"
                  onClick={() => setDeletingEventId(null)}
                  className="px-3 py-2 text-sm text-gray-600 dark:text-gray-300 hover:underline"
                >
                  Cancel
                </button>
              </div>
            )}
            {movingEventId !== null && (
              <div className="flex flex-wrap items-end gap-3 p-3 rounded-lg bg-gray-50 dark:bg-gray-700/50">
                <label className="block">
                  <span className="block text-xs text-gray-500 dark:text-gray-400 mb-1">
                    This trade actually happened on
                  </span>
                  <DatePicker
                    value={moveDate}
                    onChange={setMoveDate}
                    aria-label="This trade actually happened on"
                    max={today()}
                    className={fieldClass}
                    usePortal
                  />
                </label>
                <button
                  type="button"
                  onClick={() => void submitMove()}
                  disabled={isSaving}
                  className="px-4 py-2 bg-[#1a2332] text-white rounded-lg hover:bg-secondary transition-colors disabled:opacity-50"
                >
                  {isSaving ? 'Moving…' : 'Move the trade'}
                </button>
                <button
                  type="button"
                  onClick={() => setMovingEventId(null)}
                  className="px-3 py-2 text-sm text-gray-600 dark:text-gray-300 hover:underline"
                >
                  Cancel
                </button>
                <p className="w-full m-0 text-xs text-gray-500 dark:text-gray-400">
                  Moves the trade, the price it implied, and the register rows that carry its money
                  — the transfer or the opening position — together.
                </p>
              </div>
            )}
            {moveNote && (
              <p className="text-xs text-gray-600 dark:text-gray-300">{moveNote}</p>
            )}
            {actionArea}
          </>
        )}

        {register && (
          <>
            <div className="overflow-x-auto">
              <table className={REGISTER_LAYOUT.table}>
                <thead className={REGISTER_LAYOUT.head}>
                  <tr className={`${REGISTER_LAYOUT.row} text-left text-gray-500 dark:text-gray-400 border-b border-gray-200 dark:border-gray-700`}>
                    <th className={`${REGISTER_LAYOUT.date} font-medium`}>Date</th>
                    <th className={`${REGISTER_LAYOUT.event} font-medium`}>Event</th>
                    <th className={`${REGISTER_LAYOUT.wideOnly} font-medium`}>Price</th>
                    <th className={`${REGISTER_LAYOUT.amount} font-medium`}>Amount</th>
                    <th className={`${REGISTER_LAYOUT.value} font-medium`}>Value</th>
                  </tr>
                </thead>
                <tbody className={REGISTER_LAYOUT.section}>
                  {register.lines.map((line, index) => (
                    <tr
                      key={`${line.date ?? 'undated'}-${index}`}
                      className={`${REGISTER_LAYOUT.row} border-b border-gray-100 dark:border-gray-700/50 last:border-0`}
                    >
                      {/* nowrap, as in SecurityHistoryModal: dates must not
                          split across lines; the overflow container scrolls. */}
                      <td className={`${REGISTER_LAYOUT.date} tabular-nums whitespace-nowrap text-gray-900 dark:text-white`}>
                        {line.date === null ? '—' : formatShortDate(`${line.date}T00:00:00`)}
                      </td>
                      <td className={`${REGISTER_LAYOUT.event} text-gray-700 dark:text-gray-300`}>
                        {SOURCE_WORD[line.source]}
                        {line.price !== null && (
                          <span className="md:hidden block text-xs tabular-nums text-gray-500 dark:text-gray-400">
                            {formatUnitPrice(line.price, holding.currency)} each
                          </span>
                        )}
                      </td>
                      <td className={`${REGISTER_LAYOUT.wideOnly} tabular-nums text-gray-900 dark:text-white`}>
                        {line.price === null ? '—' : formatUnitPrice(line.price, holding.currency)}
                      </td>
                      <td className={`${REGISTER_LAYOUT.amount} tabular-nums text-gray-900 dark:text-white`}>
                        {formatCurrency(line.amount, holding.currency)}
                      </td>
                      <td className={`${REGISTER_LAYOUT.value} tabular-nums text-gray-900 dark:text-white`}>
                        {formatCurrency(line.runningValue, holding.currency)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="flex items-baseline justify-between border-t border-gray-200 dark:border-gray-700 pt-3">
              <span className="text-body text-gray-500 dark:text-gray-400">
                Value {formatCurrency(register.value, holding.currency)} · Gain{' '}
                {formatCurrency(register.gain, holding.currency)}
              </span>
              {register.pricesBeforePurchase > 0 && (
                <span className="text-xs text-gray-500 dark:text-gray-400">
                  {register.pricesBeforePurchase} earlier price
                  {register.pricesBeforePurchase === 1 ? '' : 's'} predate this purchase and are not
                  counted.
                </span>
              )}
            </div>

            {actionArea}
          </>
        )}
      </div>
      </ModalBody>
    </Modal>
  );
}
