import { useEffect, useRef, useState } from 'react';
import { useCurrencyDecimal } from '../hooks/useCurrencyDecimal';
import { toDecimal, parseMoneyInput, parseUnitPriceInput, type DecimalInstance } from '../utils/decimal';
import { FUTURE_DATE_MESSAGE, isAfterToday, todayIsoDay } from '../utils/futureDate';
import { useFxQuote } from '../hooks/useFxQuote';
import { sumInOneCurrency, useRatesTo } from '../hooks/useRatesTo';
import {
  AMOUNT_DP,
  RATE_DP,
  destinationForRate,
  rateToDisplayString,
  sourceForRate,
  type FxRateSource,
} from '../utils/fx';
import { formatDecimal } from '../utils/decimal-format';
import { ledgerDate, ledgerDayOf } from '../utils/dayKey';
import { formatShortDate } from '../utils/dateFormatter';
import { supportedCurrencies } from '../utils/currency';
import MoneyInput from './common/MoneyInput';
import { getCurrencySymbol } from '../utils/currency';
import { formatUnitPrice } from '../utils/currency-decimal';
import DatePicker from './common/DatePicker';
import StockSymbolSearch from './StockSymbolSearch';
import { fetchQuotes, type StockQuote } from '../services/stockPriceService';
import { PlusIcon, EditIcon, DeleteIcon } from './icons';
import { Modal, ModalBody, ModalFooter } from './common/Modal';
import { LoadingButton } from './loading/LoadingState';
// From the LIFTED module, not from `services/api/investmentService` — which
// re-exports all three and whose first line builds a Supabase client. This is a
// RUNTIME import (`INVESTMENT_ASSET_TYPES` is a value), so the old path put the
// cloud in a desktop bundle through a dropdown's list of asset kinds. Measured:
// it was one of the two chains left keeping the Investments route out of a
// window after the page itself went through the seam.
import {
  INVESTMENT_ASSET_TYPES,
  type InvestmentAssetType,
  type InvestmentHolding
} from '../services/investments/holding';
import { ASSET_TYPE_LABELS, assetTypeFromLookup } from '../services/investments/assetTypes';
import { holdingLabel } from '../services/investments/holdingLabel';
import { inLabelOrder } from '../services/investments/holdingOrder';
import { purchaseCashTotal } from '../services/investments/purchaseMath';
import type { Account } from '../types';

/**
 * Add, change and remove holdings — and actually keep them.
 *
 * ── WHAT CHANGED ────────────────────────────────────────────────────────────
 * This component used to hand a whole new array to `onUpdate`, which the page
 * passed to `updateAccount({ holdings })`. `holdings` is not a column of
 * `accounts` and api/accountMapping.ts strips it from every write, so the call
 * succeeded and stored nothing: every holding anyone ever entered was gone on
 * reload. Each action is now its own persisted operation against
 * public.investments, and each one reports its own failure.
 *
 * ── AND THE SYMBOL FIELD ────────────────────────────────────────────────────
 * The old form took free text and validated it with `validateSymbol`, which
 * asked Yahoo for a quote from the browser — a request the CSP blocks and Yahoo
 * would not answer anyway. It therefore rejected EVERY symbol, including AAPL,
 * with "not found". The field is now a lookup: you pick a real instrument, so
 * there is nothing left to validate.
 *
 * ── THE CURRENCY IS THE INSTRUMENT'S, NOT THE ACCOUNT'S (owner, 17 Aug) ─────
 * "Average cost per unit (GBP)" was a claim, not a question: Apple trades in
 * dollars whatever currency the account counts in, and a dollar figure filed
 * as pounds is wrong by the exchange rate forever after. Picking a symbol now
 * fetches its QUOTE — the one source that states the trading currency
 * authoritatively (LSE pence already normalised to pounds at the proxy) — and
 * the price it brings back is shown, so the owner can sanity-check the figure
 * they are about to type. No quote (a fund with no price today, the provider
 * rate-limiting) degrades to a sensible default and an editable dropdown,
 * never a blocked form.
 *
 * ── THE PURCHASE IS ALSO CASH LEAVING SOMEWHERE (owner, 17 Aug) ─────────────
 * Money's model, measured from real .mny files: a buy could name any funding
 * account (2015 of 2029 buys carried a cash leg), commission folded into the
 * total, and the cash leg moved that total. So the add form offers the same:
 * charges (stamp duty, a levy, commission) that fold into the all-in average
 * cost, and an optional "paid from" account that writes the transfer — out of
 * the chosen account, into this investment account — through the same
 * machinery every other transfer uses. The page owns those writes; this form
 * only gathers the answers.
 *
 * ── WHICHEVER FIGURE THE STATEMENT HAPPENS TO STATE (owner, 30 Aug) ─────────
 * "Offer up the user the put in the unit price paid (as per current) or to
 * offer them to put in the total cost of the holding and the system works out
 * the unit price." A contract note names a price per unit; a fund platform's
 * statement very often names only a total and a number of units, and the
 * division between them is arithmetic the app should do rather than ask a
 * person to do to four places. So the cost box asks which figure is in hand
 * before it asks for the figure.
 *
 * The two modes are exclusive in the CHARGES as well as the cost, and that is
 * the owner's ruling rather than an implementation convenience: "they cannot
 * have the total cost and then add charges so its one or the other". A total
 * is already all-in, so in total mode the Charges box is not disabled and not
 * quietly ignored — it is not there, and the saved charges are zero.
 */

/** What a save needs, independent of whether it is an add or an edit. */
export interface HoldingFormValues {
  symbol: string;
  name: string;
  quantity: DecimalInstance;
  averageCost: DecimalInstance;
  /** The currency the cost figures are IN — the instrument's, not the account's. */
  currency: string;
  assetType: InvestmentAssetType;
}

/** The cash half of an add: charges, and where the money came from. */
export interface PurchaseDetails {
  /** In the holding's currency; folds into the all-in average cost. Zero when none. */
  charges: DecimalInstance;
  /** null: just record the holding, no transfer. */
  fundingAccountId: string | null;
  /** What actually left the funding account, in ITS currency. null without funding. */
  totalPaid: DecimalInstance | null;
  /**
   * What the holding cost in the ACCOUNT's money, charges in, when its price
   * is in another currency and the figures were typed in the account's. Null
   * otherwise. It is what lets a share priced abroad be recorded with no
   * money moving and still have a cost the ledger can carry.
   */
  accountCost: DecimalInstance | null;
  /** The trade date — the transfer's date and the holding's purchase date. */
  date: Date;
  /**
   * The conversion this buy was struck at, when the instrument's currency and
   * the funding account's differ. null when they agree — there is nothing to
   * account for.
   *
   * Carried so the figure can be ACCOUNTED FOR later: a total that is 250 USD
   * at one rate and 250 USD at another are different amounts of sterling, and
   * a register that records only the sterling cannot say which happened.
   */
  fx: {
    rate: DecimalInstance;
    /** From the instrument's currency… */
    from: string;
    /** …into the funding account's. */
    to: string;
    /** Whose figure it is: the provider's, or the owner's. */
    source: FxRateSource;
    /** When the rate was true. */
    asOf: Date;
  } | null;
}

/**
 * A register row a deleted holding's own trades wrote — what the delete
 * dialog can offer to take along. Matched upstream by the writers' exact
 * descriptions and dates (holdingTraceRows). A row whose words match and whose
 * date does not arrives marked `redated`: it is named, and stays unless its
 * own tick is given. A reworded row is never on this list.
 */
export interface HoldingTraceOffer {
  id: string;
  description: string;
  date: string | Date;
  /** App-signed, in the row's own account. */
  amount: number;
  redated?: boolean;
}

interface PortfolioManagerProps {
  holdings: readonly InvestmentHolding[];
  /** The investment account's currency — the fallback when a holding has none. */
  currency: string;
  /**
   * Accounts a purchase may be funded from: open, not this account, and in
   * THIS ACCOUNT'S currency — the counterpart write mints the far side from
   * the same digits, so a cross-currency funding needs the transfer dialog's
   * confirmed-figure flow, not a silent copy. The page filters; this renders.
   */
  fundingAccounts: readonly Account[];
  onAdd: (values: HoldingFormValues, purchase: PurchaseDetails) => Promise<void>;
  onEdit: (id: string, values: HoldingFormValues) => Promise<void>;
  /** The tick's answer rides along: register rows the delete should also take. */
  onDelete: (id: string, traceRowIds: readonly string[]) => Promise<void>;
  /**
   * What the delete dialog may OFFER — the holding's own trade rows, fetched
   * when the dialog opens because the events the matching needs are erased
   * with the holding. Optional so a host without the ledger simply offers
   * nothing.
   */
  traceRowsFor?: (holding: InvestmentHolding) => Promise<HoldingTraceOffer[]>;
  /**
   * Ask this manager to open its add form from OUTSIDE — the page's own
   * "Add a holding" door, which now leads here rather than to a second modal
   * that wrote a transaction and no holding.
   *
   * A signal rather than a controlled `isAddOpen`: the page is saying "open
   * it", once, and everything after that (validating, saving, closing) belongs
   * to this component. A boolean the page owned would make the page responsible
   * for clearing it on cancel, and a page that forgot would jam the form open.
   * Any CHANGE to this value opens the form, so a second press re-opens it.
   *
   * It fires on MOUNT too, which is the usual case rather than the exception:
   * this manager is collapsed until the page expands it, so the press that
   * opens the form is the same press that brings this component into being.
   */
  openAddSignal?: number;
  /**
   * Draw the form and nothing else: the page asked to add a holding, not to
   * unfold the list. The market table above already shows what is held.
   */
  formOnly?: boolean;
  /** The add or edit form has closed, saved or not. */
  onFormClosed?: () => void;
  /**
   * Whether shares can be looked up. Where they cannot (the desktop edition
   * has no server to ask), the form takes the ticker and name as typed instead
   * of offering a search that can only fail.
   */
  canLookUpShares?: boolean;
  /**
   * Fired once the signal above has been acted on, so the page can drop it.
   *
   * Without this the signal outlives its press: expanding the same account
   * again later would remount this component with the old value still set and
   * spring the form open at nobody's request.
   */
  onAddSignalHandled?: () => void;
}

/**
 * The currency to OFFER before (or without) a quote, when the lookup did not
 * say what the listing trades in: LSE listings price in
 * pounds once the proxy has normalised the pence, a bare symbol is Yahoo's US
 * dialect, anything else falls back to the account. A guess, deliberately
 * displayed in an editable dropdown — the quote corrects it when one arrives,
 * and the owner corrects it when one does not.
 */
function defaultCurrencyFor(symbol: string, exchange: string, fallback: string): string {
  if (exchange === 'LSE' || symbol.toUpperCase().endsWith('.L')) return 'GBP';
  if (!symbol.includes('.')) return 'USD';
  return fallback;
}

const inputClass =
  'w-full px-4 py-2 border border-gray-300 dark:border-gray-600 rounded-lg focus:border-transparent dark:bg-gray-700 dark:text-white';

const labelClass = 'block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1';

const helperClass = 'mt-1 text-xs text-gray-500 dark:text-gray-400';

/**
 * A typed rate, or null while it is not yet a positive number.
 *
 * Deliberately NOT `parseMoneyInput`: a rate is a ratio, not money, and it
 * carries far more places than pennies (see utils/fx — RATE_DP is ten). A
 * half-typed box is a normal state, not an error, so this returns null rather
 * than complaining.
 */
function readPositiveRate(text: string): DecimalInstance | null {
  const trimmed = text.trim();
  if (trimmed === '') return null;
  try {
    const value = toDecimal(trimmed);
    if (!value.isFinite() || value.isNaN() || value.lessThanOrEqualTo(0)) return null;
    return value.toDecimalPlaces(RATE_DP);
  } catch {
    return null;
  }
}

const toDateInputValue = (date: Date): string => {
  const month = `${date.getMonth() + 1}`.padStart(2, '0');
  const day = `${date.getDate()}`.padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
};

export default function PortfolioManager({
  holdings,
  currency,
  fundingAccounts,
  onAdd,
  onEdit,
  onDelete,
  traceRowsFor,
  openAddSignal,
  formOnly = false,
  onFormClosed,
  canLookUpShares = true,
  onAddSignalHandled
}: PortfolioManagerProps): React.JSX.Element {
  const { formatCurrency, convert, displayCurrency } = useCurrencyDecimal();
  const [isAddOpen, setIsAddOpen] = useState(false);
  const [editing, setEditing] = useState<InvestmentHolding | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [formError, setFormError] = useState('');
  const [listError, setListError] = useState('');
  const [deletingId, setDeletingId] = useState<string | null>(null);
  /**
   * The delete CONFIRMATION, replacing window.confirm because an offer needs
   * a tick. `offers` is null while the trade rows are being looked up, then
   * the list — possibly empty, which is its own honest state. The tick
   * defaults ON: the dialog exists because the holding was a mistake, and
   * every row it lists is one the mistake's own trades wrote.
   */
  const [deleteAsking, setDeleteAsking] = useState<InvestmentHolding | null>(null);
  const [deleteOffers, setDeleteOffers] = useState<HoldingTraceOffer[] | null>(null);
  const [takeTrace, setTakeTrace] = useState(true);
  const [takeRedated, setTakeRedated] = useState(false);

  // Form state
  const [symbol, setSymbol] = useState('');
  const [name, setName] = useState('');
  const [assetType, setAssetType] = useState<InvestmentAssetType>('stock');
  const [pickingSymbol, setPickingSymbol] = useState(true);
  /**
   * A hand-typed instrument the lookup does not know (owner, 30 Aug). Its
   * name is editable — the lookup normally supplies one — and no quote is
   * fetched now or by Update quotes later; the register's Revalue is how its
   * prices arrive.
   */
  const [isManualSecurity, setIsManualSecurity] = useState(false);
  const [quantity, setQuantity] = useState('');
  /**
   * The one cost box, holding whichever figure {@link costMode} says it holds:
   * a price per unit, or the total the whole holding cost.
   *
   * One piece of state rather than two, because there is one box on screen and
   * a second hidden string would be a second answer to the same question —
   * exactly the disagreement the mode switch below exists to prevent.
   */
  const [costText, setCostText] = useState('');
  /**
   * WHICH FIGURE THE OWNER HAS (owner, 30 Aug): "offer up the user the put in
   * the unit price paid (as per current) or to offer them to put in the total
   * cost of the holding and the system works out the unit price".
   *
   * A contract note states both, but a statement from a fund platform very
   * often states only the total and the units — and dividing one by the other
   * by hand, to four places, before typing it back in, is arithmetic the app
   * is better at. 'unit' is the default because it is what the form has always
   * asked for, and nobody's habits should change for a new option they did not
   * choose.
   */
  const [costMode, setCostMode] = useState<'unit' | 'total'>('unit');
  const [holdingCurrency, setHoldingCurrency] = useState(currency);
  // Once the owner has picked a currency by hand, a quote arriving later must
  // not overrule them — they may know something the feed does not.
  const [currencyTouched, setCurrencyTouched] = useState(false);
  const [charges, setCharges] = useState('');
  const [fundingAccountId, setFundingAccountId] = useState('');
  const [totalPaid, setTotalPaid] = useState('');
  const [totalPaidTouched, setTotalPaidTouched] = useState(false);
  /**
   * The rate this ONE purchase was struck at, when the instrument prices in a
   * currency the funding account does not count in.
   *
   * Owner, 18 Aug: "a currency conversion rate box that defaults to the most
   * up to date figure we have in the system but if the user got a different
   * rate (which they likely did), they can input their own rate for this
   * transaction and we just convert in to the GBP boxes." The default matters
   * less than the override: a broker's rate includes a spread, so the
   * mid-market quote is a starting point, never the answer.
   */
  const [rateText, setRateText] = useState('');
  const [rateTouched, setRateTouched] = useState(false);
  /**
   * Which currency the COST FIGURES are being typed in, when the instrument
   * prices in one the account does not count in.
   *
   * The other half of the owner's 18 Aug ask: "enter the price and fees
   * either in his base currency … or … in the investment local currency".
   * The HOLDING is stored in the instrument's currency whichever is chosen —
   * its quotes arrive in that currency, and a gain measured across two
   * currencies is not a gain — so figures typed in the account's money are
   * converted INTO the instrument's at the rate box, and the conversion is
   * said out loud in the provenance.
   */
  const [entryCurrency, setEntryCurrency] = useState<'instrument' | 'account'>('instrument');
  const [purchaseDate, setPurchaseDate] = useState(() => toDateInputValue(new Date()));

  // The picked instrument's live quote: the trading currency stated by the
  // exchange, and a price to sanity-check the typed cost against.
  const [quote, setQuote] = useState<StockQuote | null>(null);
  const [quoteLoading, setQuoteLoading] = useState(false);
  /** Why no price came back: a whole sentence naming its symbol. */
  const [quoteError, setQuoteError] = useState<string | null>(null);

  const resetForm = (): void => {
    setSymbol('');
    setName('');
    setAssetType('stock');
    setPickingSymbol(true);
    setIsManualSecurity(false);
    setQuantity('');
    setCostText('');
    setCostMode('unit');
    setHoldingCurrency(currency);
    setCurrencyTouched(false);
    setCharges('');
    setFundingAccountId('');
    setTotalPaid('');
    setTotalPaidTouched(false);
    setRateText('');
    setRateTouched(false);
    setEntryCurrency('instrument');
    setPurchaseDate(toDateInputValue(new Date()));
    setQuote(null);
    setQuoteError(null);
    setQuoteLoading(false);
    setFormError('');
  };

  const closeModal = (): void => {
    setIsAddOpen(false);
    setEditing(null);
    resetForm();
    onFormClosed?.();
  };

  const startAdd = (): void => {
    resetForm();
    setIsAddOpen(true);
  };

  /**
   * The page's door, honoured — including on the mount the press caused.
   *
   * Keyed on a CHANGE of the value, so pressing the page's button again after
   * a cancel re-opens the form. The ref starts UNSET rather than seeded with
   * the incoming value: this component is collapsed until the page expands it,
   * so the first render usually IS the press, and seeding would swallow it.
   * The page is told the signal has been used, and drops it, which is what
   * stops the same value re-firing on a later mount.
   */
  const lastAddSignal = useRef<number | undefined>(undefined);
  useEffect(() => {
    if (openAddSignal === undefined || openAddSignal === lastAddSignal.current) return;
    lastAddSignal.current = openAddSignal;
    startAdd();
    onAddSignalHandled?.();
    // startAdd is a stable local closure over setState calls only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openAddSignal, onAddSignalHandled]);

  const startEdit = (holding: InvestmentHolding): void => {
    setFormError('');
    setSymbol(holding.symbol);
    setName(holding.name);
    setAssetType(holding.assetType);
    setPickingSymbol(false);
    setQuantity(holding.quantity.toString());
    setCostText(holding.averageCost.toString());
    // An edit changes a STORED average cost, which is already a unit price;
    // there is no total to work back from, because the charges that were
    // folded into it are not recoverable from the holding.
    setCostMode('unit');
    setHoldingCurrency(holding.currency || currency);
    setCurrencyTouched(true);
    setQuote(null);
    setQuoteError(null);
    setEditing(holding);
  };

  /** Ask the exchange what this instrument trades in, and at. */
  const loadQuote = (picked: string): void => {
    setQuote(null);
    setQuoteError(null);
    setQuoteLoading(true);
    void fetchQuotes([picked])
      .then((batch) => {
        const found = batch.quotes.get(picked.toUpperCase());
        if (found) {
          setQuote(found);
          setCurrencyTouched((touched) => {
            if (!touched) setHoldingCurrency(found.currency);
            return touched;
          });
          return;
        }
        setQuoteError(batch.errors.get(picked.toUpperCase()) ?? `No price came back for ${picked}`);
      })
      .catch(() => setQuoteError(`No price came back for ${picked}`))
      .finally(() => setQuoteLoading(false));
  };

  const handleDelete = (holding: InvestmentHolding): void => {
    // The trades are erased with the record, and the dialog OFFERS the
    // register rows those trades wrote (owner, 1 Sep 2026: "delete all
    // trace of it ever existing") — the follow-up the 27 Aug comment here
    // used to promise. The ledger is still never deleted silently: every
    // row the tick takes is listed by amount and date, and a row the owner
    // has redated or reworded matches nothing and stays.
    setListError('');
    setDeleteAsking(holding);
    setDeleteOffers(null);
    setTakeTrace(true);
    setTakeRedated(false);
    if (traceRowsFor === undefined) {
      setDeleteOffers([]);
      return;
    }
    traceRowsFor(holding)
      .then((offers) => setDeleteOffers(offers))
      .catch(() => {
        // An offer that cannot be computed is simply not made — the delete
        // itself must not be blocked by it, and the old sentence covers the
        // rows: delete them in the register.
        setDeleteOffers([]);
      });
  };

  const confirmDelete = async (): Promise<void> => {
    if (deleteAsking === null || deleteOffers === null) return;
    const holding = deleteAsking;
    const traceRowIds = deleteOffers
      .filter((offer) => (offer.redated ? takeRedated : takeTrace))
      .map((offer) => offer.id);
    setDeleteAsking(null);
    setDeletingId(holding.id);
    try {
      await onDelete(holding.id, traceRowIds);
    } catch (error) {
      setListError(
        error instanceof Error ? error.message : `Could not remove ${holding.symbol}.`
      );
    } finally {
      setDeletingId(null);
    }
  };

  const fundingAccount = fundingAccounts.find((a) => a.id === fundingAccountId) ?? null;
  const inTotalMode = costMode === 'total';
  /**
   * Charges, as they actually count — and in total mode they do not.
   *
   * The owner's ruling, 30 Aug: "If they choose total cost then the charges
   * box disappears as they cannot have the total cost and then add charges so
   * its one or the other." A total already includes the stamp duty and the
   * commission; adding them again would count them twice. The typed text is
   * left ALONE rather than cleared, so a mode switched by mistake and switched
   * straight back gives the figure back — it is hidden, not spent.
   */
  const chargesValue = inTotalMode ? 0 : charges === '' ? 0 : parseMoneyInput(charges);
  const quantityValue = Number(quantity);
  const quantityDecimal =
    Number.isFinite(quantityValue) && quantityValue > 0 ? toDecimal(quantityValue) : null;
  // FOUR places, not money's two: funds quote £0.0653 and the 2dp parse made
  // it £0.07 — wrong by 7% before anything was valued (owner, 30 Aug).
  const typedUnitCost = inTotalMode ? null : parseUnitPriceInput(costText);
  /**
   * The total, at TWO places — because a total is money, not a unit price.
   * The four-place parse belongs to the box above it and to nothing else: no
   * broker has ever charged a third of a penny for a whole holding.
   */
  const typedTotalCost = inTotalMode ? parseMoneyInput(costText) : null;

  /**
   * The unit price the total implies: total ÷ units, as a Decimal and NOT
   * rounded.
   *
   * A ratio is not money and must not be rounded like it. Round this to
   * pennies and 8,587.805 units of a £9,993.63 holding come back as £1.16 a
   * unit, which multiplies out to £9,961.85 — sixty pounds of the owner's
   * money gone to a rounding step nobody asked for. The four places the box
   * would have accepted are not enough either; they are a DISPLAY convention,
   * and the helper line below applies them to what is shown while the stored
   * figure keeps every place the division produced.
   */
  const derivedUnitCost =
    inTotalMode && typedTotalCost !== null && typedTotalCost > 0 && quantityDecimal !== null
      ? toDecimal(typedTotalCost).dividedBy(quantityDecimal)
      : null;

  /** The cost per unit this save will store, whichever box asked for it. */
  const unitCost = inTotalMode
    ? derivedUnitCost
    : typedUnitCost !== null && typedUnitCost > 0
      ? toDecimal(typedUnitCost)
      : null;

  /**
   * What the purchase costs in cash, in the HOLDING's currency — the default
   * for "total paid" whenever the funding account counts in that currency.
   * Across a currency boundary there is no default: the true figure is on the
   * broker's note, and inventing one via an FX rate would write an unverified
   * number into two registers.
   *
   * In total mode this is the typed total ITSELF, not units × the derived
   * price. The two agree to the penny here and would in almost every case,
   * but "almost" is the wrong word for the figure that leaves a bank account:
   * a division that does not terminate (three units for a tenner) comes back
   * a hundredth of a penny short, and the owner would watch the total they
   * typed reappear as something else.
   */
  const cashTotal = inTotalMode
    ? typedTotalCost !== null && typedTotalCost > 0 && quantityDecimal !== null
      ? toDecimal(typedTotalCost)
      : null
    : quantityDecimal !== null && unitCost !== null && chargesValue !== null && chargesValue >= 0
      ? purchaseCashTotal(quantityDecimal, unitCost, toDecimal(chargesValue))
      : null;

  const fundingMatchesHoldingCurrency =
    fundingAccount !== null && fundingAccount.currency === holdingCurrency;

  /**
   * A BUY ACROSS A CURRENCY BOUNDARY.
   *
   * The instrument prices in its own currency (Apple in dollars) and the
   * funding account counts in another (a sterling current account). The cash
   * that leaves is in the ACCOUNT's currency, so one conversion stands between
   * "units × price + charges" and the figure that moves.
   *
   * This used to be a refusal — "the app will not invent it from an exchange
   * rate" — which was right about inventing and wrong about helping: it left
   * the owner to do the arithmetic by hand on every foreign buy. What follows
   * offers a rate instead, says where it came from, lets it be overwritten,
   * and still leaves the total editable. Nothing is invented that is not shown
   * and attributed.
   */
  const needsConversion =
    fundingAccount !== null && fundingAccount.currency !== holdingCurrency;
  /**
   * The instrument prices in a currency the ACCOUNT does not count in. Wider
   * than `needsConversion` (which is about the chosen funding account),
   * because the reverse entry needs a rate to STORE the cost even when no
   * funding account is named — and the funding list is filtered to the
   * account's currency, so the two agree whenever both apply.
   */
  const crossCurrency = holdingCurrency !== currency;
  const enteringInAccountMoney = !editing && crossCurrency && entryCurrency === 'account';
  /** The money side of the conversion — the funding account's, or the account's own. */
  const moneyCurrency = fundingAccount?.currency ?? currency;
  const showRateBox = !editing && (needsConversion || enteringInAccountMoney);
  const fxQuote = useFxQuote(
    showRateBox ? holdingCurrency : null,
    showRateBox ? moneyCurrency : null,
    purchaseDate
  );
  const rateValue = rateText === '' ? null : readPositiveRate(rateText);
  /** The currency the price and charges boxes are speaking, right now. */
  const entryCcy = enteringInAccountMoney ? currency : holdingCurrency;
  /** Room for the symbol inside the box: DKK is wider than £. */
  const figurePad = getCurrencySymbol(entryCcy).length > 1 ? 'pl-14' : 'pl-8';

  const cashTotalKey = cashTotal !== null ? cashTotal.toDecimalPlaces(2).toString() : null;

  // Keep the editable default in step with the figures above it — until the
  // owner types their own total, which is then theirs. cashTotal is already
  // in the money's currency in two cases: the funding account counts in the
  // instrument's currency, or the boxes themselves are speaking the account's
  // money (the reverse entry) — no rate touches it either way.
  const cashTotalIsMoney = fundingMatchesHoldingCurrency || enteringInAccountMoney;

  // Seed the rate box from the quote, and only while the box is untouched: a
  // quote that resolves late must never overwrite a rate already typed.
  const quotedRateKey = fxQuote.status === 'ready' ? fxQuote.rate.toString() : null;
  useEffect(() => {
    if (rateTouched) return;
    // Emptied while there is none: another day's rate must not stay in the box.
    setRateText(quotedRateKey === null ? '' : rateToDisplayString(toDecimal(quotedRateKey)));
  }, [rateTouched, quotedRateKey]);

  // The converted total, in the funding account's currency. Same rule as the
  // same-currency default: it fills the box, and the box stays editable —
  // the contract note wins over any arithmetic done here.
  const convertedTotalKey = (() => {
    if (!needsConversion || enteringInAccountMoney) return null;
    if (cashTotal === null || rateValue === null) return null;
    const converted = destinationForRate(cashTotal, rateValue);
    return converted.ok ? converted.value.toDecimalPlaces(AMOUNT_DP).toString() : null;
  })();
  /**
   * What the box shows: the person's own figure, or the one worked out above.
   * Read, never copied in by an effect: choosing the paying account AFTER the
   * figures emptied the box, and nothing it depended on changed to fill it.
   */
  const totalPaidShown = totalPaidTouched
    ? totalPaid
    : (cashTotalIsMoney ? cashTotalKey : convertedTotalKey) ?? '';

  /** The chosen security, called what the lists will call it. */
  const picked = holdingLabel({ symbol, name, assetType });

  const previewCostBasis = cashTotal;
  const previewKey = previewCostBasis !== null ? previewCostBasis.toString() : null;

  // The preview in the owner's BASE currency, when the holding trades in
  // another. Display-only, today's cached rate — same convention as every
  // other converted figure in the app.
  const [baseEquivalent, setBaseEquivalent] = useState<DecimalInstance | null>(null);
  useEffect(() => {
    let cancelled = false;
    if (previewKey === null || entryCcy === displayCurrency) {
      setBaseEquivalent(null);
      return;
    }
    void convert(toDecimal(previewKey), entryCcy).then((converted) => {
      if (!cancelled) setBaseEquivalent(converted);
    }).catch(() => {
      if (!cancelled) setBaseEquivalent(null);
    });
    return () => { cancelled = true; };
  }, [previewKey, entryCcy, displayCurrency, convert]);

  /**
   * The list's total, CONVERTED, by the page's one rule for adding currencies
   * up: with no rate for one of them there is no total, and the currency is
   * named. It used to be added in as it stood, a dollar for a pound.
   */
  const mixedCurrencies = holdings.some((h) => (h.currency || currency) !== displayCurrency);
  const costRates = useRatesTo(holdings.map((h) => h.currency || currency), displayCurrency);
  const totalCost = costRates.loading
    ? null
    : sumInOneCurrency(
        holdings.map((h) => ({ currency: h.currency || currency, amount: toDecimal(h.costBasis) })),
        costRates.rateOf
      );
  const costIsWhole = totalCost !== null && totalCost.missing.length === 0;

  const handleSave = async (): Promise<void> => {
    setFormError('');

    if (symbol.trim() === '') {
      setFormError(canLookUpShares
        ? 'Choose a share, fund or ETF first'
        : 'Enter the ticker or a short name first');
      return;
    }

    // Checked BEFORE the cost, and the order is load-bearing in total mode:
    // the unit price there is a quotient, and a quotient with nothing to
    // divide by is not a small error but a meaningless one.
    if (quantityDecimal === null) {
      setFormError('Units must be a positive number');
      return;
    }

    if (inTotalMode) {
      if (typedTotalCost === null || typedTotalCost <= 0) {
        setFormError('Total cost must be a positive amount');
        return;
      }
    } else if (typedUnitCost === null || typedUnitCost <= 0) {
      setFormError('Average cost must be a positive amount');
      return;
    }

    if (chargesValue === null || chargesValue < 0) {
      setFormError('Charges must be zero or more');
      return;
    }

    // The purchase date is where the position starts: the buy event, the
    // opening-position row and any funding transfer are all dated by it, and
    // those rows are transactions. None is dated after today (owner, 1 to 2
    // Dec 2026; utils/futureDate). An edit does not move the date, so only an
    // add is asked.
    if (!editing && isAfterToday(purchaseDate)) {
      setFormError(FUTURE_DATE_MESSAGE);
      return;
    }

    /**
     * THE REVERSE ENTRY'S CONVERSION. The boxes were speaking the account's
     * money; the holding is stored in the instrument's currency (its quotes
     * arrive in that currency, and a gain measured across two currencies is
     * not a gain). So the typed figures convert INTO the instrument's
     * currency here, at the rate on screen — division, because the rate is
     * quoted as 1 instrument-unit in account money. What the owner typed is
     * what the cash side uses; the stored figures are derived, and the
     * provenance note says at what rate.
     *
     * Total mode needs no special pleading to cross a currency: the total is
     * money like the price it replaces, so it converts by the same rate, and
     * the unit price divides out of the converted total afterwards.
     */
    if (enteringInAccountMoney && rateValue === null) {
      setFormError(
        `Enter the rate — 1 ${holdingCurrency} in ${currency} — so figures typed ` +
        `in ${currency} can be stored in the instrument's own currency`
      );
      return;
    }

    let storedCost: DecimalInstance;
    let storedCharges: DecimalInstance;

    if (inTotalMode) {
      /**
       * CONVERT THE TOTAL, THEN DIVIDE — never the other way round.
       *
       * `sourceForRate` rounds its answer to pennies, which is right for the
       * money it was written for and ruinous for a ratio: divide first and
       * the £1.16370015 a unit comes back as £1.16. Converting the total is
       * the same conversion applied to the figure that is actually money,
       * and the division that follows inherits every place of it.
       */
      let totalInInstrument = toDecimal(typedTotalCost ?? 0);
      if (enteringInAccountMoney && rateValue !== null) {
        const converted = sourceForRate(totalInInstrument, rateValue);
        if (!converted.ok) {
          setFormError('That rate cannot convert this total — check both');
          return;
        }
        totalInInstrument = converted.value;
      }
      storedCost = totalInInstrument.dividedBy(quantityDecimal);
      // One or the other, per the owner: a total already includes them.
      storedCharges = toDecimal(0);
    } else {
      storedCost = toDecimal(typedUnitCost ?? 0);
      storedCharges = toDecimal(chargesValue);
      if (enteringInAccountMoney && rateValue !== null) {
        const costConverted = sourceForRate(storedCost, rateValue);
        const chargesConverted = storedCharges.greaterThan(0)
          ? sourceForRate(storedCharges, rateValue)
          : { ok: true as const, value: toDecimal(0) };
        if (!costConverted.ok || !chargesConverted.ok) {
          setFormError('That rate cannot convert these figures — check both');
          return;
        }
        storedCost = costConverted.value;
        storedCharges = chargesConverted.value;
      }
    }

    const values: HoldingFormValues = {
      symbol: symbol.trim(),
      name: name.trim() || symbol.trim(),
      quantity: quantityDecimal,
      averageCost: storedCost,
      currency: holdingCurrency,
      assetType
    };

    let purchase: PurchaseDetails = {
      charges: storedCharges,
      fundingAccountId: null,
      totalPaid: null,
      accountCost: enteringInAccountMoney
        ? (inTotalMode
            ? toDecimal(typedTotalCost ?? 0)
            : quantityDecimal.times(toDecimal(typedUnitCost ?? 0)).plus(chargesValue)
          ).toDecimalPlaces(2)
        : null,
      date: ledgerDate(purchaseDate),
      // In the reverse entry the conversion happened whether or not any money
      // moves: the stored cost derives from typed figures through the rate,
      // and that must be accountable even on a holding recorded with no
      // funding transfer.
      fx: enteringInAccountMoney && rateValue !== null
        ? {
            rate: rateValue,
            from: holdingCurrency,
            to: currency,
            source: !rateTouched && fxQuote.status === 'ready' && fxQuote.source === 'api'
              ? 'api'
              : 'manual',
            asOf: !rateTouched && fxQuote.status === 'ready' ? fxQuote.asOf : new Date()
          }
        : null
    };

    if (!editing && fundingAccountId !== '') {
      if (needsConversion && rateValue === null) {
        setFormError(
          `Enter the rate this purchase was converted at — 1 ${holdingCurrency} in ` +
          `${fundingAccount?.currency ?? 'the funding account’s currency'}`
        );
        return;
      }
      const paidValue = parseMoneyInput(totalPaidShown);
      if (paidValue === null || paidValue <= 0) {
        setFormError(
          needsConversion
            ? `Enter the total paid in ${fundingAccount?.currency ?? 'the funding account’s currency'} — the figure on the contract note`
            : 'Enter the total paid, including charges'
        );
        return;
      }
      if (Number.isNaN(purchase.date.getTime())) {
        setFormError('Enter the date the purchase settled');
        return;
      }
      purchase = {
        ...purchase,
        fundingAccountId,
        totalPaid: toDecimal(paidValue),
        /*
         * 'api' ONLY for a live quote accepted with no edit at all — the same
         * rule the cross-currency transfer dialog applies, and for the same
         * reason: the fallback table is wrong the day after it was written, so
         * stamping it with the provider's name would put their word on a
         * figure they never quoted. Accepting it is fine; the record then says
         * the owner answered for it.
         */
        fx: needsConversion && rateValue !== null && fundingAccount !== null
          ? {
              rate: rateValue,
              from: holdingCurrency,
              to: fundingAccount.currency,
              source: !rateTouched && fxQuote.status === 'ready' && fxQuote.source === 'api'
                ? 'api'
                : 'manual',
              asOf: !rateTouched && fxQuote.status === 'ready' ? fxQuote.asOf : new Date()
            }
          : null
      };
    }

    setIsSaving(true);
    try {
      if (editing) {
        await onEdit(editing.id, values);
      } else {
        await onAdd(values, purchase);
      }
      closeModal();
    } catch (error) {
      // The holding stays on screen with what the user typed, so nothing they
      // entered is lost to a failed save.
      setFormError(
        error instanceof Error ? error.message : 'That could not be saved. Try again.'
      );
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      {!formOnly && (
        <>
          <div className="flex justify-between items-center">
            <h3 className="text-lg font-semibold text-gray-900 dark:text-white">
              Holdings ({holdings.length})
            </h3>
            {/* No button here. "Add holding" is in the market table's own row of
                buttons just above, and a second one opened the same form. */}
          </div>

          {listError && (
            <div role="alert" className="p-3 bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 rounded-lg">
              <p className="text-sm text-red-600 dark:text-red-400">{listError}</p>
            </div>
          )}

          {holdings.length === 0 ? (
            /* No band. The sentence and its button sat on a tinted strip, with its
               own inset, inside a card, below a divider — three levels of
               container for one sentence and one control. Weight before boxes:
               space separates them just as well. (Design, 27 Aug §6.) */
            <div className="text-center py-12">
              <p className="text-gray-500 dark:text-gray-400 mb-4">
                No holdings yet. Add the shares, funds or ETFs this account holds.
              </p>
              <button
                type="button"
                onClick={startAdd}
                className="inline-flex items-center gap-2 px-6 py-3 bg-[#1a2332] text-white rounded-lg hover:bg-secondary transition-colors"
              >
                <PlusIcon size={20} aria-hidden="true" />
                Add your first holding
              </button>
            </div>
          ) : (
            <div className="space-y-3">
              {inLabelOrder(holdings).map((holding) => (
                <div
                  key={holding.id}
                  className="flex items-center justify-between p-4 bg-white dark:bg-gray-800 rounded-lg shadow-sm hover:shadow-md transition-shadow"
                >
                  <div className="flex-1 min-w-0">
                    <h4 className="font-semibold text-gray-900 dark:text-white">
                      {holdingLabel(holding).title}
                      <span className="ml-2 text-xs font-normal text-gray-500 dark:text-gray-400">
                        {ASSET_TYPE_LABELS[holding.assetType]}
                      </span>
                    </h4>
                    <p className="text-sm text-gray-500 dark:text-gray-400 truncate">
                      {formatDecimal(holding.quantity, 4)} units @{' '}
                      {formatUnitPrice(holding.averageCost, holding.currency || currency)}
                    </p>
                  </div>

                  <div className="flex items-center gap-6">
                    <div className="text-right">
                      <p className="text-sm text-gray-500 dark:text-gray-400">Cost basis</p>
                      <p className="font-semibold text-gray-900 dark:text-white tabular-nums">
                        {formatCurrency(holding.costBasis, holding.currency || currency)}
                      </p>
                    </div>

                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => startEdit(holding)}
                        className="p-2 text-gray-600 dark:text-gray-400 hover:text-primary dark:hover:text-primary rounded-lg hover:bg-gray-100 dark:hover:bg-gray-700 transition-colors"
                        aria-label={`Edit ${holdingLabel(holding).title}`}
                      >
                        <EditIcon size={18} aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDelete(holding)}
                        disabled={deletingId === holding.id}
                        className="p-2 text-gray-600 dark:text-gray-400 hover:text-red-600 dark:hover:text-red-400 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-700 transition-colors disabled:opacity-50"
                        aria-label={`Remove ${holdingLabel(holding).title}`}
                      >
                        <DeleteIcon size={18} aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                </div>
              ))}

              <div className="mt-4 pt-4 border-t border-gray-200 dark:border-gray-700">
                <div className="flex justify-between items-center">
                  <span className="font-semibold text-gray-900 dark:text-white">
                    Total cost basis
                    {/* Named only when it did WORK: with a dollar holding in the
                        list, an unlabelled total silently added currencies. */}
                    {mixedCurrencies && totalCost !== null && (
                      <span className="ml-2 text-xs font-normal text-gray-500 dark:text-gray-400">
                        {costIsWhole
                          ? `in ${displayCurrency}, ${costRates.basis}`
                          : `no exchange rate for ${totalCost.missing.join(', ')}, so no total`}
                      </span>
                    )}
                  </span>
                  <span className="text-xl font-bold text-gray-900 dark:text-white tabular-nums">
                    {totalCost !== null && costIsWhole
                      ? `${mixedCurrencies ? '\u2248 ' : ''}${formatCurrency(totalCost.total, displayCurrency)}`
                      : '—'}
                  </span>
                </div>
              </div>
            </div>
          )}
        </>
      )}

      <Modal
        isOpen={isAddOpen || editing !== null}
        onClose={closeModal}
        title={editing ? `Edit ${holdingLabel(editing).title}` : 'Add a holding'}
      >
        {/* ModalBody, not bare children: the Modal renders children unpadded
            and the 24px gutter lives HERE — measured at ~2px against Add New
            Account's ~23px, which was the whole of the "not as contained"
            impression (Design, 27 Aug second look, §1). */}
        <ModalBody>
        <div className="space-y-4">
          <div>
            {(canLookUpShares || !pickingSymbol) && (
              <label className={labelClass}>
                Share, fund or ETF
              </label>
            )}
            {pickingSymbol && !canLookUpShares ? (
              <>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label htmlFor="holding-typed-symbol" className={labelClass}>
                      Ticker or short name
                    </label>
                    <input
                      id="holding-typed-symbol"
                      type="text"
                      value={symbol}
                      onChange={(e) => setSymbol(e.target.value.toUpperCase())}
                      spellCheck={false}
                      autoCapitalize="none"
                      autoFocus
                      disabled={isSaving}
                      className={inputClass}
                    />
                  </div>
                  <div>
                    <label htmlFor="holding-typed-name" className={labelClass}>
                      Full name (optional)
                    </label>
                    <input
                      id="holding-typed-name"
                      type="text"
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      disabled={isSaving}
                      className={inputClass}
                    />
                  </div>
                </div>
                <p className={helperClass}>
                  Record its prices yourself from the holding&rsquo;s register (Revalue).
                </p>
              </>
            ) : pickingSymbol ? (
              <StockSymbolSearch
                onSelect={(picked, match) => {
                  setSymbol(picked);
                  setName(match.name);
                  setAssetType(assetTypeFromLookup(match.type));
                  setPickingSymbol(false);
                  setIsManualSecurity(false);
                  if (!currencyTouched) {
                    setHoldingCurrency(
                      match.currency ?? defaultCurrencyFor(picked, match.exchange, currency)
                    );
                  }
                  loadQuote(picked);
                }}
                onManual={(typed) => {
                  // The typed text is the SYMBOL, uppercased the way tickers
                  // are written; the name starts as the same text and the
                  // field below invites a fuller one. No quote is fetched —
                  // there is nothing to fetch.
                  setSymbol(typed.toUpperCase());
                  setName(typed);
                  setPickingSymbol(false);
                  setIsManualSecurity(true);
                  setQuote(null);
                  setQuoteError(null);
                  setQuoteLoading(false);
                }}
                autoFocus={!editing}
              />
            ) : (
              <div className="flex items-center justify-between gap-3 px-4 py-2 border border-gray-300 dark:border-gray-600 rounded-lg dark:bg-gray-700">
                <span className="min-w-0">
                  <span className="block font-medium text-gray-900 dark:text-white">{picked.title}</span>
                  {!isManualSecurity && picked.detail !== null && (
                    <span className="block text-xs text-gray-500 dark:text-gray-400 truncate">{picked.detail}</span>
                  )}
                </span>
                <button
                  type="button"
                  onClick={() => { setPickingSymbol(true); setIsManualSecurity(false); }}
                  className="shrink-0 text-sm text-primary hover:underline"
                >
                  Change
                </button>
              </div>
            )}
            {isManualSecurity && !pickingSymbol && (
              <div className="mt-2">
                <label htmlFor="holding-manual-name" className={labelClass}>
                  Name
                </label>
                <input
                  id="holding-manual-name"
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  disabled={isSaving}
                  className={inputClass}
                />
                <p className={helperClass}>
                  A holding you added by hand — quotes won&rsquo;t update it. Record its prices
                  yourself from the holding&rsquo;s register (Revalue).
                </p>
              </div>
            )}
            {/* What the exchange says it trades at — the sanity check for the
                cost about to be typed, and the authority for the currency. */}
            {quoteLoading && (
              <p className={helperClass}>Checking the current price…</p>
            )}
            {quoteError !== null && !quoteLoading && !pickingSymbol && (
              <p className={helperClass}>
                {quoteError}. You can still save it: check the currency below.{' '}
                <button
                  type="button"
                  onClick={() => loadQuote(symbol)}
                  className="underline underline-offset-2 hover:text-gray-900 dark:hover:text-white"
                >
                  Try again
                </button>
              </p>
            )}
            {quote && (
              <p className={helperClass}>
                Trading at {formatUnitPrice(toDecimal(quote.price), quote.currency)} ({quote.currency})
              </p>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="holding-asset-type" className={labelClass}>
                Kind
              </label>
              <select
                id="holding-asset-type"
                value={assetType}
                onChange={(e) => {
                  const chosen = INVESTMENT_ASSET_TYPES.find((type) => type === e.target.value);
                  if (chosen) setAssetType(chosen);
                }}
                disabled={isSaving}
                className={inputClass}
              >
                {INVESTMENT_ASSET_TYPES.map((type) => (
                  <option key={type} value={type}>
                    {ASSET_TYPE_LABELS[type]}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="holding-quantity" className={labelClass}>
                Units held
              </label>
              <input
                id="holding-quantity"
                type="number"
                value={quantity}
                onChange={(e) => setQuantity(e.target.value)}
                placeholder="0"
                step="any"
                min="0"
                disabled={isSaving}
                className={inputClass}
              />
              <p className={helperClass}>
                Fractional units are fine.
              </p>
            </div>

            <div>
              {/* WHICH FIGURE DO YOU HAVE? A platform statement often gives
                  the total and the units and no price at all; a contract note
                  gives the price. Asking is cheaper than making the owner
                  divide 9,993.63 by 8,587.805 in their head and type the
                  answer to four places. The segmented pair is the house
                  idiom — the same border and pressed treatment the budget
                  wizard's months-or-years choice uses. */}
              {!editing && (
                <>
                  <span className="block text-xs text-gray-500 dark:text-gray-400 mb-1">
                    I know the
                  </span>
                  <div className="inline-flex rounded-lg border border-line dark:border-gray-600 overflow-hidden mb-2">
                    {(['unit', 'total'] as const).map((mode) => (
                      <button
                        key={mode}
                        type="button"
                        onClick={() => {
                          if (mode === costMode) return;
                          setCostMode(mode);
                          // CLEAR THE BOX. A number typed as a price per unit
                          // is not a total, and £1.1637 silently re-read as
                          // "the whole holding cost £1.16" would be a wrong
                          // answer that looked like a kept one.
                          setCostText('');
                          // The prefilled total paid was computed under the
                          // old meaning of that box; recompute rather than
                          // carry a stale figure (same reasoning as "Enter
                          // figures in" below).
                          setTotalPaidTouched(false);
                          setTotalPaid('');
                        }}
                        aria-pressed={costMode === mode}
                        disabled={isSaving}
                        className={`px-3 py-1.5 text-sm ${
                          costMode === mode
                            ? 'bg-primary-action text-on-primary-action'
                            : 'text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-700'
                        }`}
                      >
                        {mode === 'unit' ? 'Unit price' : 'Total cost'}
                      </button>
                    ))}
                  </div>
                </>
              )}
              <label htmlFor="holding-average-cost" className={labelClass}>
                {inTotalMode ? 'Total cost of the holding' : 'Average cost per unit'}
              </label>
              {/* The symbol INSIDE the field, live from Priced in — the field
                  says its own currency, the way Opening balance wears its £,
                  and the label loses its parenthetical (Design, 27 Aug second
                  look, §4). */}
              <div className="relative">
                <span aria-hidden="true" className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-500 dark:text-gray-400 pointer-events-none">
                  {getCurrencySymbol(entryCcy)}
                </span>
                <MoneyInput
                  id="holding-average-cost"
                  value={costText}
                  onChange={setCostText}
                  className={`${inputClass} ${figurePad}`}
                  disabled={isSaving}
                  // Four places for a price, two for a total: a total is money
                  // and no broker bills a third of a penny for a whole
                  // holding, while a fund really is quoted at £0.0653.
                  decimals={inTotalMode ? 2 : 4}
                />
              </div>
              {inTotalMode && (
                <p className={helperClass}>
                  {derivedUnitCost !== null
                    ? `= ${formatUnitPrice(derivedUnitCost, entryCcy)} a unit`
                    : 'Divided by the units above to give the price per unit.'}
                </p>
              )}
            </div>

            <div>
              <label htmlFor="holding-currency" className={labelClass}>
                Priced in
              </label>
              {/* The instrument's own currency — set from the quote when one
                  arrives, editable always. Apple is dollars whatever currency
                  the account counts in. */}
              <select
                id="holding-currency"
                value={holdingCurrency}
                onChange={(e) => {
                  setHoldingCurrency(e.target.value);
                  setCurrencyTouched(true);
                }}
                disabled={isSaving}
                className={inputClass}
              >
                {/* "GBP £" fits the closed select where "GBP — British
                    Pound" ran into the chevron (Design, 27 Aug §3); the full
                    name rides the title for anyone who hovers. */}
                {supportedCurrencies.map((option) => (
                  <option key={option.code} value={option.code} title={option.name}>
                    {option.code}{option.symbol === option.code ? '' : ` ${option.symbol}`}
                  </option>
                ))}
              </select>
            </div>

            {/* WHICH CURRENCY IS THE CONTRACT NOTE IN? (owner, 18 Aug: "enter
                the price and fees either in his base currency … or … in the
                investment local currency"). The holding is STORED in the
                instrument's currency either way — its quotes arrive in that
                currency, and a gain measured across two currencies is not a
                gain — so figures typed in the account's money convert at the
                rate box, and the note on the holding says so. */}
            {!editing && crossCurrency && (
              // Full width: its options are sentences ("USD — the
              // instrument's currency"), and at half a column the closed
              // box cut them mid-word while the row beside it sat empty
              // (owner, 1 Sep 2026).
              <div className="sm:col-span-2">
                <label htmlFor="holding-entry-currency" className={labelClass}>
                  Enter figures in
                </label>
                <select
                  id="holding-entry-currency"
                  value={entryCurrency}
                  onChange={(e) => {
                    setEntryCurrency(e.target.value === 'account' ? 'account' : 'instrument');
                    // The default total was computed under the old meaning of
                    // the boxes; recompute rather than carry a stale figure.
                    setTotalPaidTouched(false);
                    setTotalPaid('');
                  }}
                  disabled={isSaving}
                  className={inputClass}
                >
                  <option value="instrument">{holdingCurrency} — the instrument's currency</option>
                  <option value="account">{currency} — your money</option>
                </select>
                <p className={helperClass}>
                  {enteringInAccountMoney
                    ? `Stored in ${holdingCurrency} either way, converted at the rate below — so gains can be measured against its ${holdingCurrency} quotes.`
                    : `The contract note's figures, as the instrument prices them.`}
                </p>
              </div>
            )}
          </div>

          {!editing && (
            <>
              {/* GONE IN TOTAL MODE (owner, 30 Aug): "they cannot have the
                  total cost and then add charges so its one or the other". A
                  total is already all-in, and a second box beside it would
                  invite the same commission to be counted twice. */}
              {!inTotalMode && (
                <div>
                  <label htmlFor="holding-charges" className={labelClass}>
                    Charges — stamp duty, levies, commission
                  </label>
                  <div className="relative">
                    <span aria-hidden="true" className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-500 dark:text-gray-400 pointer-events-none">
                      {getCurrencySymbol(entryCcy)}
                    </span>
                    <MoneyInput
                      id="holding-charges"
                      value={charges}
                      onChange={setCharges}
                      className={`${inputClass} ${figurePad}`}
                      disabled={isSaving}
                    />
                  </div>
                  <p className={helperClass}>
                    Folded into the cost basis, the way a contract note&rsquo;s total is.
                  </p>
                </div>
              )}

              <div>
                <label htmlFor="holding-funding" className={labelClass}>
                  Paid from
                </label>
                <select
                  id="holding-funding"
                  value={fundingAccountId}
                  onChange={(e) => {
                    setFundingAccountId(e.target.value);
                    setTotalPaidTouched(false);
                    setTotalPaid('');
                  }}
                  disabled={isSaving}
                  className={inputClass}
                >
                  <option value="">Just record the holding — no money moves</option>
                  {fundingAccounts.map((account) => (
                    <option key={account.id} value={account.id}>
                      {account.name}
                    </option>
                  ))}
                </select>
                {/* One line now, not three: the list is principled — this
                    portfolio's own cash, nothing else — so the prose no longer
                    has to explain away a hundred strangers (Design, 27 Aug). */}
                {/* P8b: the transfer sentence renders only when a transfer
                    will actually be written (Design, 27 Aug §1). */}
                {fundingAccounts.length === 0 ? (
                  <p className={helperClass}>
                    No cash account is paired with this portfolio — pair one in Account Settings to
                    fund buys from it.
                  </p>
                ) : fundingAccountId !== null ? (
                  <p className={helperClass}>
                    Writes the transfer: out of the cash account, into this investment account.
                  </p>
                ) : null}
              </div>

              {/* THE RATE, whenever a conversion stands anywhere in this buy:
                  between the instrument and the money that pays for it, or —
                  the reverse entry — between the figures being typed and the
                  currency the holding is stored in. Outside the funding block
                  because the second case needs no funding account at all. */}
              {showRateBox && (
                <div>
                  <label htmlFor="holding-fx-rate" className={labelClass}>
                    Rate: 1 {holdingCurrency} in {moneyCurrency}
                  </label>
                  <input
                    id="holding-fx-rate"
                    type="text"
                    inputMode="decimal"
                    value={rateText}
                    onChange={(event) => {
                      setRateText(event.target.value);
                      setRateTouched(true);
                    }}
                    className={inputClass}
                    disabled={isSaving}
                    placeholder="0.0000"
                  />
                  <p className={helperClass}>
                    {fxQuote.status === 'ready' && !rateTouched
                      ? `${purchaseDate < todayIsoDay() ? `The rate for ${formatShortDate(fxQuote.asOf)}` : "Today's rate"}, from ${fxQuote.provider}. Your broker's will differ — type theirs and the figures follow.`
                      : fxQuote.status === 'unavailable' && !rateTouched
                        ? 'No rate available for this pair — the one on your contract note is the one that happened.'
                        : 'Your rate for this purchase. The figures follow it.'}
                  </p>
                </div>
              )}

              {/* ALWAYS shown, funded or not (owner, 30 Aug: "If I am
                  retrospectively trying to fill in some missing history,
                  there is no 'start date'"). This date is where the position
                  starts existing: the buy event, the opening-position row
                  and the valuation walk all anchor to it, and hidden it
                  defaulted every backfilled holding to TODAY — which put
                  the buy after every real price and valued the lot at
                  exactly £0.00 of delta. */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="holding-purchase-date" className={labelClass}>
                    Purchase date
                  </label>
                  <DatePicker
                    id="holding-purchase-date"
                    value={purchaseDate}
                    onChange={setPurchaseDate}
                    className={inputClass}
                    aria-label="Purchase date"
                    usePortal
                    max={todayIsoDay()}
                  />
                  <p className={helperClass}>
                    When you bought it — where its value starts counting.
                  </p>
                </div>
                {fundingAccountId !== '' && (
                  <div>
                    <label htmlFor="holding-total-paid" className={labelClass}>
                      Total paid ({fundingAccount?.currency ?? currency})
                    </label>
                    <MoneyInput
                      id="holding-total-paid"
                      value={totalPaidShown}
                      onChange={(value) => {
                        setTotalPaid(value);
                        setTotalPaidTouched(true);
                      }}
                      className={inputClass}
                      disabled={isSaving}
                    />
                    <p className={helperClass}>
                      {needsConversion && !enteringInAccountMoney
                        ? `${inTotalMode ? 'The total above' : '(Units × cost + charges)'} × the rate above — change it if the contract note says otherwise. The ${fundingAccount?.currency ?? 'account'} figure is what moves.`
                        : inTotalMode
                          ? 'The total above, prefilled — change it if the cash that left differs.'
                          : 'Units × cost + charges, prefilled — change it if the contract note says otherwise.'}
                    </p>
                  </div>
                )}
              </div>
            </>
          )}

          {previewCostBasis && (
            <div className="p-4 bg-gray-50 dark:bg-gray-700/50 rounded-lg space-y-1">
              <p className="text-sm text-gray-600 dark:text-gray-400">
                Cost basis: {formatCurrency(previewCostBasis, entryCcy)}
                {chargesValue !== null && chargesValue > 0 && ' including charges'}
              </p>
              {baseEquivalent !== null && (
                <p className="text-xs text-gray-500 dark:text-gray-400">
                  ≈ {formatCurrency(baseEquivalent, displayCurrency)} at today's rate
                </p>
              )}
            </div>
          )}

          {formError && (
            <div role="alert" className="p-3 bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 rounded-lg">
              <p className="text-sm text-red-600 dark:text-red-400">{formError}</p>
            </div>
          )}

        </div>
        </ModalBody>
        {/* The four-role footer pair, matching Add New Account: an OUTLINED
            secondary beside the filled primary, divider above (ModalFooter
            carries it), both one height. Bare text beside a filled button read
            as an afterthought and gave the reader nothing to aim at (Design,
            27 Aug second look, §2). */}
        <ModalFooter>
          <div className="flex justify-end gap-3">
            <button
              type="button"
              onClick={closeModal}
              className="px-4 py-2 rounded-lg border border-gray-300 dark:border-gray-600 text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-700 transition-colors"
            >
              Cancel
            </button>
            <LoadingButton
              isLoading={isSaving}
              onClick={() => void handleSave()}
              className="px-6 py-2 bg-[#1a2332] text-white rounded-lg hover:bg-secondary transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
              loadingText="Saving…"
            >
              {/* No tick. A tick means DONE, and this button means DO IT — it
                  described the state after a press, on a control nobody had
                  pressed yet. It also wrapped the label onto a second line at
                  narrow widths, with the glyph stranded alone on the first.
                  This is the only filled control in the modal; it needs no
                  help being found. (Design, 27 Aug §3.) */}
              {editing ? 'Save changes' : 'Add holding'}
            </LoadingButton>
          </div>
        </ModalFooter>
      </Modal>

      {/* THE DELETE, WITH ITS OFFER. A holding deleted here was recorded in
          error (a real ending is a SALE), so the dialog lists the register
          rows the mistake's own trades wrote and offers to take them too —
          one tick, every row named by amount and date. Rows it cannot vouch
          for (redated, reworded) are not listed and not touched. */}
      {deleteAsking !== null && (
        <Modal
          isOpen
          onClose={() => setDeleteAsking(null)}
          title={`Remove ${holdingLabel(deleteAsking).title} from this account's holdings?`}
          size="md"
        >
          <ModalBody>
            <p className="text-sm text-gray-700 dark:text-gray-200">
              Its recorded trades are removed too. If it was sold and truly
              owned, record a sale instead — deleting is for a holding that
              should never have existed.
            </p>
            {deleteOffers === null ? (
              <p className="mt-3 text-sm text-gray-500 dark:text-gray-400">
                Looking up the register rows its trades wrote…
              </p>
            ) : deleteOffers.length === 0 ? (
              <p className="mt-3 text-sm text-gray-500 dark:text-gray-400">
                Any purchase transfer stays in the registers — delete it there
                if it was part of the mistake.
              </p>
            ) : (
              <div className="mt-3 space-y-4">
                {([false, true] as const).map((redated) => {
                  const rows = deleteOffers.filter((offer) => (offer.redated === true) === redated);
                  if (rows.length === 0) return null;
                  const one = rows.length === 1;
                  return (
                    <div key={String(redated)}>
                      <label className="flex items-start gap-2.5 text-sm text-gray-700 dark:text-gray-200">
                        <input
                          type="checkbox"
                          checked={redated ? takeRedated : takeTrace}
                          onChange={(event) => (redated ? setTakeRedated : setTakeTrace)(event.target.checked)}
                          className="mt-0.5"
                        />
                        <span>
                          Also delete the {one ? 'register row' : `${rows.length} register rows`}{' '}
                          {redated
                            ? `worded like its trades but dated another day. Left unticked, ${one ? 'it stays and still counts' : 'they stay and still count'} in this account's balance.`
                            : "its trades wrote. A transfer's other side goes with it."}
                        </span>
                      </label>
                      <ul className="mt-2 ml-7 space-y-1">
                        {rows.map((offer) => (
                          <li
                            key={offer.id}
                            className="text-xs text-gray-500 dark:text-gray-400 tabular-nums"
                          >
                            {offer.description} — {formatCurrency(Math.abs(offer.amount), currency)},{' '}
                            {formatShortDate(`${ledgerDayOf(offer.date)}T00:00:00`)}
                          </li>
                        ))}
                      </ul>
                    </div>
                  );
                })}
                <p className="text-xs text-gray-500 dark:text-gray-400">
                  A row you have reworded is not listed and stays: delete it in the register if it
                  was part of the mistake.
                </p>
              </div>
            )}
          </ModalBody>
          <ModalFooter>
            <div className="flex items-center justify-end gap-2 w-full">
              <button
                type="button"
                onClick={() => setDeleteAsking(null)}
                className="px-4 py-2 min-h-[44px] text-sm font-medium border border-line dark:border-gray-600 text-gray-700 dark:text-gray-200 rounded-lg hover:bg-gray-50 dark:hover:bg-gray-700 transition-colors"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => void confirmDelete()}
                disabled={deleteOffers === null}
                className="px-4 py-2 min-h-[44px] text-sm font-medium rounded-lg bg-red-600 text-white hover:bg-red-700 transition-colors disabled:opacity-50"
              >
                Remove holding
              </button>
            </div>
          </ModalFooter>
        </Modal>
      )}
    </div>
  );
}
