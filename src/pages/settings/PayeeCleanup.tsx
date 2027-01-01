import React, { useCallback, useDeferredValue, useEffect, useMemo, useState } from 'react';
import { useApp, type TransactionDescription } from '../../contexts/AppContextSupabase';
import { useToast } from '../../contexts/ToastContext';
import { useCurrencyDecimal } from '../../hooks/useCurrencyDecimal';
import { useRowWorth } from '../../hooks/useRowMoney';
import { useIsMobileViewport } from '../../hooks/useMediaQuery';
import PageWrapper from '../../components/PageWrapper';
import { VirtualizedTable, type Column } from '../../components/VirtualizedTable';
import EmptyState from '../../components/EmptyState';
import FilteredEmptyState from '../../components/FilteredEmptyState';
import RenamePayeesModal from '../../components/RenamePayeesModal';
import DismissedPayeeSuggestions from '../../components/DismissedPayeeSuggestions';
import { SearchIcon, XIcon } from '../../components/icons';
import {
  summarisePayees,
  filterPayees,
  buildPayeeClusters,
  isPayeeSortField,
  orderClusters,
  sortPayees,
  withoutHiddenPayees,
  type ClusterOrder,
  type PayeeCluster,
  type PayeeSortField,
  type PayeeSummary,
} from '../../utils/payeeCleanup';
import {
  dismissedKeys,
  isPayeeDismissalKind,
  payeeHiddenDismissalKey,
  payeeLineDismissalKey,
  payeeMerchantDismissalKey,
} from '../../utils/suggestionDismissals';
import type { DismissalKind, SuggestionDismissal } from '../../types';
import { getDateLocale } from '../../utils/dateFormatter';
import { formatCount } from '../../utils/localeFormat';

/**
 * Payee cleanup — one screen for the thousands of near-duplicate payees a
 * bank feed creates by baking a transaction reference into every description.
 *
 * The screen never decides anything. It counts, it suggests which payees look
 * like one merchant, renames exactly what the user ticked — and remembers the
 * suggestions they refused, so a guess that is wrong for their register is
 * wrong once rather than every time they open the page.
 */

/**
 * How tall the suggestions list is, in px, before it starts scrolling.
 *
 * A max-height rather than a height: with three suggestions the box is three
 * rows tall, and with three hundred it is this, so the screen never opens with
 * a pane of empty ruled lines. Chosen to cut the seventh row in half — a list
 * that ends mid-row is visibly a list with more in it, which a list ending
 * flush against a border is not.
 *
 * Every suggestion is rendered into it. The old screen showed the top eight of
 * an unstated total, which is what the owner reported: "when you tidy up one,
 * the next appears, so I don't really know how many different suggestions the
 * system is making."
 */
const SUGGESTION_LIST_MAX_HEIGHT = 224;

/**
 * How tall the payee list is, in px.
 *
 * A NUMBER on a wrapper, with `h-full` on the table inside it, and both halves
 * are load-bearing — see the comment on the table below. This is the same shape
 * the register uses (pages/AccountTransactions).
 */
const LIST_HEIGHT = 560;

const dateRange = (payee: PayeeSummary): string => {
  const format = (d: Date): string =>
    d.toLocaleDateString(getDateLocale(), { month: 'short', year: 'numeric' });
  const from = format(payee.earliest);
  const to = format(payee.latest);
  return from === to ? from : `${from} – ${to}`;
};

/**
 * What the user has refused, from both places it can live: saved for good, and
 * refused a moment ago for this sitting only. One set, because the suggestion
 * has to disappear the instant it is refused, whichever answer follows.
 *
 * `saved` is added to in place — it is the fresh Set dismissedKeys just built,
 * never state held anywhere.
 */
const withSessionKeys = (saved: Set<string>, thisSitting: ReadonlySet<string>): Set<string> => {
  for (const key of thisSitting) saved.add(key);
  return saved;
};

/**
 * The orders, in the words of the question each one answers. "Most
 * transactions" is the order the screen has always used and still opens in —
 * the biggest win first, which is why the old eight chips showed what they
 * showed. The payee-count pair reads the same list by how far a merchant
 * fragmented, from either end; A–Z is "where is the one I came here for".
 */
const ORDERS: ReadonlyArray<{ value: ClusterOrder; label: string; hint: string }> = [
  {
    value: 'transactions',
    label: 'Most transactions',
    hint: 'Biggest tidy-up first',
  },
  {
    value: 'most-payees',
    label: 'Most payees',
    hint: 'Widest spread first',
  },
  {
    value: 'fewest-payees',
    label: 'Fewest payees',
    hint: 'Near-singletons first',
  },
  {
    value: 'alphabetical',
    label: 'A–Z',
    hint: 'By merchant name',
  },
];

/** The tick's column and Leave out's, in px: a phone's payee column is what is left. */
const PICK_WIDTH = 48;
const LEAVE_OUT_WIDTH = 110;

/**
 * Two lines of name, the figures, and the dates. Taller beside Leave out, where
 * the count and the total take a line each. A long list draws every row at
 * exactly this height, so too small a figure lays one row over the next.
 */
const PHONE_ROW_HEIGHT = 96;
const PHONE_ROW_HEIGHT_LEAVING_OUT = 116;

/** What the sortable headings offer, for a phone, which has one column to head. */
const PHONE_ORDERS: readonly { field: PayeeSortField; direction: 'asc' | 'desc'; label: string }[] = [
  { field: 'count', direction: 'desc', label: 'Most transactions' },
  { field: 'count', direction: 'asc', label: 'Fewest transactions' },
  { field: 'total', direction: 'desc', label: 'Largest total' },
  { field: 'total', direction: 'asc', label: 'Smallest total' },
  { field: 'payee', direction: 'asc', label: 'Name, A to Z' },
  { field: 'payee', direction: 'desc', label: 'Name, Z to A' },
  { field: 'merchant', direction: 'asc', label: 'What they look like, A to Z' },
  { field: 'merchant', direction: 'desc', label: 'What they look like, Z to A' },
];

interface SuggestionRowProps {
  cluster: PayeeCluster;
  active: boolean;
  onPick: (cluster: PayeeCluster) => void;
}

/**
 * One suggested merchant, as a row in the scrolling list.
 *
 * Memoised, and taking `active` as a boolean rather than reading the selected
 * key itself, so that picking a suggestion re-renders the two rows whose state
 * actually changed rather than all of them. That is the difference between a
 * list that stays instant at a few hundred suggestions and one that stutters
 * on every click.
 *
 * The counts are the reason to pick one before another — alphabetical order
 * makes a suggestion findable, it does not make it worth doing — so they are on
 * the row in both orders, not only when sorted by them.
 */
const SuggestionRow = React.memo(function SuggestionRow({
  cluster,
  active,
  onPick,
}: SuggestionRowProps): React.JSX.Element {
  return (
    <li>
      <button
        type="button"
        onClick={() => onPick(cluster)}
        aria-pressed={active}
        // ring-inset, because the row is flush to the sides of a box that
        // scrolls: an outset focus ring would be clipped by the overflow.
        className={`w-full flex items-baseline gap-3 px-3 py-2 text-left text-xs transition-colors ${
          active
            // The selected wash is the house pair (stock-blue ruling, 28 Aug
            // 2026): brand navy at a tenth on light, and a lifted grey surface
            // on dark, where a tenth of a near-black navy is no wash at all.
            // The same two ACCOUNT_ROW_SELECTED_CLASS wears.
            ? 'bg-primary/10 dark:bg-gray-700/50 text-gray-900 dark:text-gray-100'
            : 'text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-700'
        }`}
      >
        <span className="truncate font-medium" title={cluster.key}>{cluster.key}</span>
        <span
          className={`ml-auto shrink-0 tabular-nums ${
            active ? 'text-gray-800 dark:text-gray-200' : 'text-gray-500 dark:text-gray-400'
          }`}
        >
          {formatCount(cluster.members.length)} payees ·{' '}
          {formatCount(cluster.transactionCount)} transactions
        </span>
      </button>
    </li>
  );
});

/**
 * A refusal, written the moment it is made. There is no "and never again?"
 * follow-up any more (owner, 29 Aug: refusing IS the judgment) — safe as one
 * step because every refusal is its own restorable row in "Dismissed
 * suggestions" at the foot of this page.
 */
interface RefusalBatch {
  kind: DismissalKind;
  /**
   * One key per refusal to save: one for the two single-subject kinds, and one
   * per ticked payee when a selection is being taken off the page.
   */
  subjectKeys: string[];
  /** Said once the refusal is saved — the consequence, not the count. */
  success: string;
  /**
   * What NOT saving means, in the future tense. Named per refusal because the
   * three consequences differ: a suggestion comes back as a suggestion, a
   * hidden payee comes back into the list.
   */
  ifNotSaved: string;
}

/**
 * A refusal the user made and the database would not take.
 *
 * Kept on the page rather than shouted once in a toast, because the payees it
 * is about have already left the list for this sitting: without this the screen
 * would look exactly as it does after a successful save, and the user would
 * find out it had not worked the next time they opened the page. It carries the
 * unsaved keys so Try again re-attempts precisely what failed.
 */
interface SaveFailure {
  kind: DismissalKind;
  /** Still unsaved — what Try again will attempt. */
  subjectKeys: string[];
  /** How many of the batch did save. */
  saved: number;
  ifNotSaved: string;
  success: string;
  /** Why, as the service reported it. */
  reason: string;
}

/** What one pass over a batch of refusals actually managed to write. */
interface SaveOutcome {
  saved: number;
  failedKeys: string[];
  reason: string;
}

/**
 * The last rename, held so it can be taken back — the owner's own ask, after a
 * mis-ticked selection rewrote 771 descriptions in ten seconds: "I realised
 * straight away but it was too late. I think we should offer the user a brief
 * 'undo' after each change."
 *
 * ONE batch, the last one, and only for this sitting. Nothing here is
 * persisted and nothing is written down: navigate away and it is gone, which
 * is exactly what was asked for and also what keeps it honest — an undo that
 * outlived the page would be a promise about rows the page can no longer see.
 * The durable record already exists on the server: `financial_audit_log` holds
 * the before and after of every transaction update, so recovering an old
 * rename from history is possible and is a different feature from this one.
 */
interface RenameBatch {
  /** The name every one of these rows was given. */
  name: string;
  /** How many rows the rename actually rewrote — the rename's own count. */
  renamed: number;
  /**
   * Each row's own payee before the rename. A rename collapses many payees
   * into one name, so putting "the previous name" back would be a second
   * rename; every row has to carry its own wording.
   */
  previous: TransactionDescription[];
}

/** A run of writes going out, row by row — the count on screen while it does. */
interface UndoProgress {
  done: number;
  total: number;
}

/** What the one shot back actually managed, once it has been taken. */
interface UndoOutcome {
  restored: number;
  /** Still reading `name`, because the ledger refused to put them back. */
  failed: number;
  /** What those failures still read — named, never left to be guessed. */
  name: string;
}

/**
 * Why a save failed, in the words of whatever refused it.
 *
 * The database's own sentence, not a friendly paraphrase of it: a refusal this
 * screen cannot save is nearly always structural — a constraint that has not
 * been widened yet, a connection that is not there — and the exact wording is
 * what makes it fixable rather than mysterious.
 */
const reasonFrom = (error: unknown): string => {
  if (error instanceof Error && error.message.trim() !== '') return error.message;
  if (typeof error === 'string' && error.trim() !== '') return error;
  return 'no reason given';
};

export default function PayeeCleanup(): React.JSX.Element {
  const {
    transactions,
    suggestionDismissals,
    suggestionDismissalsStatus,
    refreshSuggestionDismissals,
    dismissSuggestion,
    restoreSuggestion,
    restoreTransactionDescriptions,
  } = useApp();
  const { formatCurrency } = useCurrencyDecimal();
  const worthOf = useRowWorth();
  const { showSuccess, showError } = useToast();

  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [renameOpen, setRenameOpen] = useState(false);
  /** The merchant whose suggestion is being worked on, if any. */
  const [activeKey, setActiveKey] = useState<string | null>(null);
  /**
   * Which order the suggestions are listed in. Not persisted: this page has no
   * saved-preference mechanism of its own, and the choice is a lens on one
   * sitting's work rather than a setting.
   */
  const [order, setOrder] = useState<ClusterOrder>('transactions');
  /**
   * Which column the payee list is ordered by.
   *
   * Opens on the busiest payees first — the order summarisePayees has always
   * returned and the one the screen has always shown, so nothing moves until a
   * header is clicked.
   */
  const [sortField, setSortField] = useState<PayeeSortField>('count');
  const [sortDirection, setSortDirection] = useState<'asc' | 'desc'>('desc');
  /**
   * Refused this sitting — the bridge between the click and the persisted
   * refusal arriving back through suggestionDismissals (and, if the write
   * failed, what keeps the refusal honoured on screen while the failure note
   * says it was not saved).
   */
  const [sittingMerchants, setSittingMerchants] = useState<ReadonlySet<string>>(new Set());
  const [sittingLines, setSittingLines] = useState<ReadonlySet<string>>(new Set());
  const [sittingHidden, setSittingHidden] = useState<ReadonlySet<string>>(new Set());
  const [savingDismissal, setSavingDismissal] = useState(false);
  const [saveFailure, setSaveFailure] = useState<SaveFailure | null>(null);
  const [restoringKey, setRestoringKey] = useState<string | null>(null);
  /** The one shot back — see RenameBatch. Replaced by the next rename. */
  const [lastRename, setLastRename] = useState<RenameBatch | null>(null);
  const [undoing, setUndoing] = useState<UndoProgress | null>(null);
  const [undone, setUndone] = useState<UndoOutcome | null>(null);

  // Read once when the page opens, the same as every sweep does: a refusal
  // saved on another device has to be honoured here too.
  useEffect(() => {
    void refreshSuggestionDismissals();
  }, [refreshSuggestionDismissals]);

  // One pass over every transaction, memoised on the array identity. Filtering
  // runs against the summaries (thousands) rather than the transactions (tens
  // of thousands), and the query is deferred so a keystroke never waits on the
  // filter — the list catches up a frame later instead of the field stuttering.
  const everyPayee = useMemo(() => summarisePayees(transactions, worthOf), [transactions, worthOf]);

  const refused = useMemo(() => ({
    merchants: withSessionKeys(
      dismissedKeys(suggestionDismissals, 'payee-merchant'), sittingMerchants
    ),
    lines: withSessionKeys(dismissedKeys(suggestionDismissals, 'payee-line'), sittingLines),
    hidden: withSessionKeys(dismissedKeys(suggestionDismissals, 'payee-hidden'), sittingHidden),
  }), [suggestionDismissals, sittingMerchants, sittingLines, sittingHidden]);

  /**
   * The payees this screen still has anything to say about.
   *
   * Hidden payees are dropped HERE, before the list, the suggestions and every
   * count are computed from it — so "off this page" means off all of it, and no
   * figure can go on counting something the user cannot see.
   */
  const payees = useMemo(
    () => withoutHiddenPayees(everyPayee, refused.hidden),
    [everyPayee, refused.hidden]
  );
  const hiddenCount = everyPayee.length - payees.length;

  const deferredQuery = useDeferredValue(query);
  const shown = useMemo(() => filterPayees(payees, deferredQuery), [payees, deferredQuery]);
  /**
   * The same payees, in the order the header asked for.
   *
   * A separate array from `shown` on purpose: "Showing X of Y" and "select all
   * shown" are about WHICH payees are on screen, and re-ordering them changes
   * neither figure. Sorting the filtered list rather than the whole register
   * keeps the work proportional to what is actually being looked at.
   */
  const sortedShown = useMemo(
    () => sortPayees(shown, sortField, sortDirection),
    [shown, sortField, sortDirection]
  );

  const dismissalsChecked =
    suggestionDismissalsStatus === 'ready' || suggestionDismissalsStatus === 'error';

  /**
   * Every suggestion the screen still has to make — the list, and the number
   * the heading states.
   *
   * Built from `payees` (already minus the hidden ones) and `refused` (minus
   * the merchants and lines the user has struck off), so the count in the
   * heading cannot drift from the rows beneath it: they are the same array.
   */
  const allClusters = useMemo(() => buildPayeeClusters(payees, refused), [payees, refused]);
  const orderedClusters = useMemo(() => orderClusters(allClusters, order), [allClusters, order]);
  /**
   * What tidying every suggestion would do, which is the point of stating the
   * total at all: a number of groups on its own says how much work there is,
   * not what the work is worth.
   */
  const payeesInSuggestions = useMemo(
    () => allClusters.reduce((sum, cluster) => sum + cluster.members.length, 0),
    [allClusters]
  );
  const activeCluster = useMemo(
    () => allClusters.find(cluster => cluster.key === activeKey) ?? null,
    [allClusters, activeKey]
  );

  const payeeDismissals = useMemo(
    () => suggestionDismissals.filter(d => isPayeeDismissalKind(d.kind)),
    [suggestionDismissals]
  );

  /**
   * The payees the active suggestion is still made of — which is not the same
   * as "every payee whose text looks like this merchant", once one has been
   * left out. The row for a payee that has been left out stays in the list (a
   * refusal hides a suggestion, never a payee), and has to say so rather than
   * go on offering to leave out something already left out.
   */
  const activeMembers = useMemo(
    () => new Set((activeCluster?.members ?? []).map(m => m.description)),
    [activeCluster]
  );

  const selectedPayees = useMemo(
    () => payees.filter(p => selected.has(p.description)),
    [payees, selected]
  );
  const selectedTransactionCount = useMemo(
    () => selectedPayees.reduce((sum, p) => sum + p.count, 0),
    [selectedPayees]
  );

  const toggle = useCallback((description: string): void => {
    setSelected(prev => {
      const next = new Set(prev);
      if (next.has(description)) {
        next.delete(description);
      } else {
        next.add(description);
      }
      return next;
    });
  }, []);

  const untick = useCallback((descriptions: string[]): void => {
    setSelected(prev => {
      const next = new Set(prev);
      for (const description of descriptions) next.delete(description);
      return next;
    });
  }, []);

  // ADDS the filtered payees to what is already ticked rather than replacing
  // it — a user who selects an Amazon batch, then searches "interest", must
  // not have the Amazon batch silently dropped by the next select-all.
  const selectAllShown = useCallback((): void => {
    setSelected(prev => {
      const next = new Set(prev);
      for (const payee of shown) next.add(payee.description);
      return next;
    });
  }, [shown]);

  /**
   * A suggestion is a shortcut to a SELECTION, never to a rename: it narrows
   * the list to the cluster and ticks its members, so what is about to change
   * is on screen and can be un-ticked before anything is written.
   */
  const applyCluster = useCallback((cluster: PayeeCluster): void => {
    setQuery(cluster.key);
    setActiveKey(cluster.key);
    setSelected(new Set(cluster.members.map(m => m.description)));
  }, []);

  /**
   * Write a batch of refusals, one row each, and report exactly what got
   * through. Sequential rather than in parallel: these are small batches, the
   * order is the user's own, and a burst of inserts that half-fails is far
   * harder to say anything true about afterwards.
   *
   * Never throws. The caller needs the partial result — which keys are saved
   * and which are not — far more than it needs an exception.
   */
  const saveRefusals = useCallback(async (
    kind: DismissalKind,
    keys: string[]
  ): Promise<SaveOutcome> => {
    let saved = 0;
    const failedKeys: string[] = [];
    let reason = '';
    for (const key of keys) {
      try {
        // No transaction ids, deliberately: this refusal is about payee text,
        // which outlives any particular row — re-import a statement and the same
        // wording arrives on brand new transactions.
        await dismissSuggestion(kind, key, []);
        saved += 1;
      } catch (error) {
        failedKeys.push(key);
        // The first reason is the one shown: a batch that fails fails for one
        // cause (no connection, a constraint), and repeating it per row would
        // bury the consequence under the same sentence forty times.
        if (reason === '') reason = reasonFrom(error);
      }
    }
    return { saved, failedKeys, reason };
  }, [dismissSuggestion]);

  /** Write a refusal the moment it is made — see RefusalBatch. */
  const persistRefusals = useCallback(async (batch: RefusalBatch): Promise<void> => {
    setSavingDismissal(true);
    try {
      const outcome = await saveRefusals(batch.kind, batch.subjectKeys);
      if (outcome.failedKeys.length === 0) {
        showSuccess(batch.success, 'Refused — remembered');
        return;
      }
      // Said on the page rather than only in a toast: the payees are already
      // out of the list, so the screen looks saved whether it saved or not.
      setSaveFailure({
        kind: batch.kind,
        subjectKeys: outcome.failedKeys,
        saved: outcome.saved,
        ifNotSaved: batch.ifNotSaved,
        success: batch.success,
        reason: outcome.reason,
      });
      showError(new Error('That could not be saved — see the note on the page.'));
    } finally {
      setSavingDismissal(false);
    }
  }, [saveRefusals, showSuccess, showError]);

  /**
   * Refusing a whole suggested merchant. It goes out of sight immediately and
   * the refusal is written in the same breath — see RefusalBatch. The members
   * are unticked with it: refusing the grouping is not the same as leaving it
   * queued up for a rename.
   */
  const refuseMerchant = useCallback((cluster: PayeeCluster): void => {
    const subjectKey = payeeMerchantDismissalKey(cluster.key);
    setSittingMerchants(prev => new Set(prev).add(subjectKey));
    untick(cluster.members.map(m => m.description));
    setActiveKey(null);
    setQuery('');
    void persistRefusals({
      kind: 'payee-merchant',
      subjectKeys: [subjectKey],
      success: `“${cluster.key}” will not be suggested again. Nothing was renamed and no payee `
        + 'is hidden — bring it back any time from “Dismissed suggestions” at the foot of this page.',
      ifNotSaved: 'it will be suggested again the next time this page opens',
    });
  }, [untick, persistRefusals]);

  /** Refusing one payee's place in a suggestion. The payee itself stays listed. */
  const refuseLine = useCallback((merchantKey: string, payee: PayeeSummary): void => {
    const subjectKey = payeeLineDismissalKey(merchantKey, payee.description);
    setSittingLines(prev => new Set(prev).add(subjectKey));
    untick([payee.description]);
    void persistRefusals({
      kind: 'payee-line',
      subjectKeys: [subjectKey],
      success: `“${payee.description}” will stay out of the “${merchantKey}” suggestion. `
        + 'Nothing was renamed and the payee is still in the list below.',
      ifNotSaved: 'it will be part of that suggestion again the next time this page opens',
    });
  }, [untick, persistRefusals]);

  /**
   * The widest refusal, and the one the owner asked for: the ticked payees come
   * off this page altogether — out of the list, out of every suggestion, out of
   * every count on the screen — rather than out of one grouping.
   *
   * Per payee, deliberately, so the answer is exactly as granular as the
   * selection was: some of a suggestion, all of it, or a handful of unrelated
   * lines picked out by hand. Each one is undone on its own from "Dismissed
   * suggestions" at the foot of the page.
   */
  const hideSelected = useCallback((): void => {
    const descriptions = selectedPayees.map(p => p.description);
    if (descriptions.length === 0) return;
    const subjectKeys = descriptions.map(payeeHiddenDismissalKey);

    setSittingHidden(prev => {
      const next = new Set(prev);
      for (const key of subjectKeys) next.add(key);
      return next;
    });
    untick(descriptions);
    setActiveKey(null);
    setSaveFailure(null);

    const many = descriptions.length > 1;
    void persistRefusals({
      kind: 'payee-hidden',
      subjectKeys,
      success: many
        ? `${formatCount(descriptions.length)} payees will not be listed or suggested here `
          + 'again. Nothing was renamed and no transaction changed — bring any of them back from '
          + '“Dismissed suggestions” at the foot of this page.'
        : `“${descriptions[0]}” will not be listed or suggested here again. Nothing was renamed `
          + 'and no transaction changed — bring it back any time from “Dismissed suggestions” at '
          + 'the foot of this page.',
      ifNotSaved: many
        ? 'they will be back in the list the next time this page opens'
        : 'it will be back in the list the next time this page opens',
    });
  }, [selectedPayees, untick, persistRefusals]);

  const retrySave = useCallback(async (): Promise<void> => {
    if (!saveFailure) return;
    setSavingDismissal(true);
    try {
      const outcome = await saveRefusals(saveFailure.kind, saveFailure.subjectKeys);
      if (outcome.failedKeys.length === 0) {
        setSaveFailure(null);
        showSuccess(saveFailure.success, 'Left out in future');
        return;
      }
      setSaveFailure({
        ...saveFailure,
        subjectKeys: outcome.failedKeys,
        saved: saveFailure.saved + outcome.saved,
        reason: outcome.reason,
      });
    } finally {
      setSavingDismissal(false);
    }
  }, [saveFailure, saveRefusals, showSuccess]);

  /**
   * A rename has landed: clear the ticks it was made from, and hold it.
   *
   * Holding it REPLACES whatever was held before. One batch, the last one — an
   * undo of a rename two renames ago would be putting back wording that the
   * rename in between may have overwritten again, which is a promise this
   * screen cannot keep from memory alone.
   */
  const handleRenamed = useCallback((
    name: string,
    renamed: number,
    previous: TransactionDescription[]
  ): void => {
    setSelected(new Set());
    setUndone(null);
    setLastRename({ name, renamed, previous });
  }, []);

  /**
   * Put every row of the last rename back to the payee it had.
   *
   * One shot: the batch goes whether or not every write landed, which is the
   * house rule for this kind of undo (see FilterAndFileList) and the only one
   * that keeps "the last change" meaning one unambiguous thing. What the
   * ledger refused is counted and named instead, so a partial undo is a
   * sentence about your register rather than a silent shortfall.
   */
  const undoRename = useCallback(async (): Promise<void> => {
    if (lastRename === null) return;
    const { previous, name } = lastRename;
    if (previous.length === 0) return;

    setUndone(null);
    setUndoing({ done: 0, total: previous.length });
    try {
      const restored = await restoreTransactionDescriptions(
        previous,
        done => setUndoing({ done, total: previous.length })
      );
      setUndone({ restored, failed: previous.length - restored, name });
      setLastRename(null);
    } catch (error) {
      // The restore counts its own failures rather than throwing, so this is
      // the seam itself falling over — nothing was put back and the batch is
      // deliberately still held, so the press can be made again.
      showError(error);
    } finally {
      setUndoing(null);
    }
  }, [lastRename, restoreTransactionDescriptions, showError]);

  const handleRestore = useCallback(async (dismissal: SuggestionDismissal): Promise<void> => {
    setRestoringKey(dismissal.subjectKey);
    try {
      await restoreSuggestion(dismissal.kind, dismissal.subjectKey);
      // Also drop this sitting's copy of the refusal, or Restore would appear
      // to do nothing at all: the session set would go on hiding it until the
      // page was reloaded.
      const forget = (prev: ReadonlySet<string>): ReadonlySet<string> => {
        if (!prev.has(dismissal.subjectKey)) return prev;
        const next = new Set(prev);
        next.delete(dismissal.subjectKey);
        return next;
      };
      setSittingMerchants(forget);
      setSittingLines(forget);
      setSittingHidden(forget);
      showSuccess(
        dismissal.kind === 'payee-hidden'
          ? 'That payee is back in the list above.'
          : 'It is back in the suggestions above.',
        'Restored'
      );
    } catch (error) {
      showError(error);
    } finally {
      setRestoringKey(null);
    }
  }, [restoreSuggestion, showSuccess, showError]);

  const onPhone = useIsMobileViewport();

  const columns: Column<PayeeSummary>[] = useMemo(() => {
    const pick: Column<PayeeSummary> = {
      key: 'pick',
      header: '',
      width: PICK_WIDTH,
      accessor: (payee) => (
        <input
          type="checkbox"
          checked={selected.has(payee.description)}
          onChange={() => toggle(payee.description)}
          onClick={(e) => e.stopPropagation()}
          className="rounded"
          aria-label={`Select ${payee.description}`}
        />
      ),
    };

    // Only while a suggestion is being worked on, and only against the payees
    // that suggestion is made of: "leave this one out" means nothing about a
    // payee nobody has proposed grouping.
    const leaveOut: Column<PayeeSummary>[] = activeCluster === null ? [] : [{
      key: 'leave-out',
      header: '',
      width: LEAVE_OUT_WIDTH,
      className: 'text-right',
      headerClassName: 'text-right',
      accessor: (payee: PayeeSummary) => {
        if (activeMembers.has(payee.description)) {
          return (
            <button
              type="button"
              onClick={(e) => { e.stopPropagation(); refuseLine(activeCluster.key, payee); }}
              aria-label={`Leave out ${payee.description} from the ${activeCluster.key} suggestion`}
              className="px-2.5 py-1 text-xs font-medium rounded-lg border border-gray-300 dark:border-gray-600 text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-700 transition-colors"
            >
              Leave out
            </button>
          );
        }
        if (payee.merchantKey === activeCluster.key) {
          return <span className="text-xs text-gray-400 dark:text-gray-500">Left out</span>;
        }
        return null;
      },
    }];

    /*
     * ONE COLUMN ON A PHONE. Five of them shared 300px: every name was cut to
     * three letters and every total ran off the edge, on the one page whose job
     * is telling near-identical names apart. What a suggestion "looks like" is
     * left to the suggestions list above, which says it in full.
     */
    if (onPhone) {
      return [pick, {
        key: 'payee',
        header: 'Payee',
        width: `calc(100% - ${PICK_WIDTH + (leaveOut.length > 0 ? LEAVE_OUT_WIDTH : 0)}px)`,
        accessor: (payee) => (
          <div className="min-w-0">
            <div className="line-clamp-2 break-words text-sm text-gray-900 dark:text-white">
              {payee.description}
            </div>
            <div className="flex flex-wrap justify-between gap-x-3 text-sm tabular-nums text-gray-700 dark:text-gray-300">
              <span>{formatCount(payee.count)} transaction{payee.count === 1 ? '' : 's'}</span>
              <span className="whitespace-nowrap">{formatCurrency(payee.total)}</span>
            </div>
            <div className="truncate text-xs text-gray-500 dark:text-gray-400">
              {payee.leftOut > 0
                ? `${formatCount(payee.leftOut)} not counted: no exchange rate`
                : dateRange(payee)}
            </div>
          </div>
        ),
      }, ...leaveOut];
    }

    return [pick,
    // Every column that HOLDS something sorts; the checkbox and Leave out do
    // not, because neither is a value a list can be put in order of.
    {
      key: 'payee',
      header: 'Payee',
      width: '38%',
      sortable: true,
      accessor: (payee) => (
        <div className="min-w-0">
          <div className="truncate text-sm text-gray-900 dark:text-white" title={payee.description}>
            {payee.description}
          </div>
          <div className="text-xs text-gray-400 dark:text-gray-500">{dateRange(payee)}</div>
        </div>
      ),
    },
    {
      key: 'merchant',
      header: 'Looks like',
      width: '22%',
      sortable: true,
      accessor: (payee) => (
        <span className="truncate block text-xs text-gray-500 dark:text-gray-400">
          {payee.merchantKey ?? '—'}
        </span>
      ),
    },
    {
      key: 'count',
      header: 'Transactions',
      width: 120,
      className: 'text-right',
      headerClassName: 'text-right',
      sortable: true,
      accessor: (payee) => (
        <span className="text-sm tabular-nums text-gray-700 dark:text-gray-300">
          {formatCount(payee.count)}
        </span>
      ),
    },
    {
      key: 'total',
      header: 'Total',
      width: 140,
      className: 'text-right',
      headerClassName: 'text-right',
      sortable: true,
      accessor: (payee) => (
        <span className="text-sm tabular-nums whitespace-nowrap text-gray-700 dark:text-gray-300">
          {formatCurrency(payee.total)}
          {payee.leftOut > 0 && (
            <span className="block text-xs text-gray-500 dark:text-gray-400">{formatCount(payee.leftOut)} not counted: no exchange rate</span>
          )}
        </span>
      ),
    },
    ...leaveOut];
  }, [selected, toggle, formatCurrency, activeCluster, activeMembers, refuseLine, onPhone]);

  return (
    <PageWrapper title="Payee cleanup" contentClassName="space-y-4">
      <p className="text-sm text-gray-600 dark:text-gray-400">
        Banks put a different reference in every line, so one shop arrives as
        hundreds of payees. Tick the ones that are really the same merchant and
        give them a single name — your register, reports and payee memory then
        see one shop instead of hundreds.
      </p>

      {allClusters.length > 0 && (
        <div className="bg-white dark:bg-gray-800 rounded-lg border border-line dark:border-gray-700 p-4">
          <div className="flex flex-wrap items-center gap-3 mb-1">
            {/* The total, in the heading, because the owner could not tell how
                much work the page was proposing: "when you tidy up one, the
                next appears, so I don't really know how many different
                suggestions the system is making." It is stated only once the
                refusals have been read — a number that drops the moment they
                arrive would be worse than no number at all. */}
            <h2 className="text-sm font-semibold text-gray-900 dark:text-white">
              {!dismissalsChecked
                ? 'These look like the same merchant'
                : allClusters.length === 1
                  ? '1 group looks like the same merchant'
                  : `${formatCount(allClusters.length)} groups look like the same merchant`}
            </h2>
            {/* One suggestion has no order to choose. */}
            {dismissalsChecked && allClusters.length > 1 && (
              <div
                role="group"
                aria-label="Order the suggestions"
                className="ml-auto inline-flex rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 p-0.5"
              >
                {ORDERS.map(({ value, label, hint }) => (
                  <button
                    key={value}
                    type="button"
                    onClick={() => setOrder(value)}
                    aria-pressed={order === value}
                    title={hint}
                    className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors ${
                      order === value
                        ? 'bg-[#1a2332] dark:bg-[#2d3a4d] text-white'
                        : 'text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-gray-200'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            )}
          </div>
          <p className="text-xs text-gray-500 dark:text-gray-400 mb-3">
            {dismissalsChecked && (
              <>
                Tidying them all would give {formatCount(payeesInSuggestions)} payees{' '}
                {formatCount(allClusters.length)}{' '}
                {allClusters.length === 1 ? 'name' : 'names'}.{' '}
              </>
            )}
            A guess from the payee text. Choosing one narrows the list and ticks
            its payees — nothing is renamed until you say so.
          </p>

          {suggestionDismissalsStatus === 'error' && (
            <p className="mb-3 text-sm rounded-lg px-3 py-2 bg-amber-50 dark:bg-amber-900/20 text-amber-800 dark:text-amber-300">
              The suggestions you asked to leave out could not be read, so some of them may be
              offered again below. Nothing has changed — reload the page to try again.
            </p>
          )}

          {!dismissalsChecked ? (
            <p className="text-sm text-gray-500 dark:text-gray-400">
              Checking which of these you have already refused…
            </p>
          ) : (
            /* A plain scrolling box rather than a virtualised one, deliberately.
               A virtualised list is MEASURED — it renders nothing at all until
               the browser answers "how tall is your parent?", which is the trap
               the payee table below had to be rescued from — and the ceiling
               here is orders of magnitude lower than the table's: a register of
               9,000 payees produced 18 suggestions in the measured case and
               4,500 in a contrived worst case where every payee pairs off with
               exactly one other, against the tens of thousands of rows the table
               must survive. Rows are memoised so picking one re-renders two.

               The element persists across renders, so the browser keeps its
               scroll position when a suggestion is refused and the rest close
               up — the user stays where they were working. */
            <ul
              aria-label="Suggested merchants"
              style={{ maxHeight: SUGGESTION_LIST_MAX_HEIGHT }}
              className="overflow-y-auto rounded-xl border border-gray-200 dark:border-gray-700 divide-y divide-gray-100 dark:divide-gray-700"
            >
              {orderedClusters.map(cluster => (
                <SuggestionRow
                  key={cluster.key}
                  cluster={cluster}
                  active={cluster.key === activeKey}
                  onPick={applyCluster}
                />
              ))}
            </ul>
          )}

          {/* The refusals live here rather than on the rows: the decision only
              makes sense once the payees behind the guess are on screen. */}
          {activeCluster !== null && (
            /* Neutral, not blue: this panel restates what the suggestion IS so
               the two refusals below it can be told apart. It is not a warning
               and it is not a link (stock-blue ruling, 28 Aug 2026). */
            <div className="mt-3 rounded-xl border border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-700/50 px-3 py-2">
              <div className="flex flex-wrap items-center gap-3">
                {/* What the SUGGESTION is, not what is ticked: the user is
                    free to untick rows, and this line must stay true when they
                    do. */}
                <p className="text-sm text-gray-900 dark:text-gray-200">
                  <strong>{activeCluster.key}</strong> — {formatCount(activeCluster.members.length)}{' '}
                  payee{activeCluster.members.length === 1 ? '' : 's'},{' '}
                  {formatCount(activeCluster.transactionCount)} transaction
                  {activeCluster.transactionCount === 1 ? '' : 's'} between them.
                </p>
                <button
                  type="button"
                  onClick={() => refuseMerchant(activeCluster)}
                  className="ml-auto px-3 py-1.5 text-xs font-medium rounded-lg border border-gray-300 dark:border-gray-600 text-gray-900 dark:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-700 transition-colors"
                >
                  Not the same merchant
                </button>
              </div>
              {/* Three refusals, three consequences, said in the order they
                  narrow: the user has to be able to tell which one they are
                  invoking without learning any vocabulary. */}
              <p className="mt-1 text-xs text-gray-800/80 dark:text-gray-300/80">
                Only some of them belong together? <strong>Leave out</strong> beside a payee keeps
                just that one out of this grouping. <strong>Not the same merchant</strong> drops the
                whole grouping. Both leave every payee in the list below — to take payees off this
                page altogether, tick them and use <strong>Don't offer these again</strong>.
              </p>
            </div>
          )}
        </div>
      )}

      <div className="bg-white dark:bg-gray-800 rounded-lg border border-line dark:border-gray-700 p-4 space-y-3">
        <div className="relative">
          <SearchIcon
            size={16}
            className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none"
          />
          <input
            type="search"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              // Typing is leaving the suggestion behind: the panel and the
              // per-payee buttons belong to the list the chip put on screen.
              setActiveKey(null);
            }}
            placeholder="Search payees — try amazon, or interest"
            aria-label="Search payees"
            // Raw payee strings off a bank feed are the least dictionary-like
            // text in the app; this is the box most likely to be underlined
            // end to end.
            spellCheck={false}
            autoCapitalize="none"
            className="w-full pl-9 pr-3 py-2 bg-white dark:bg-gray-900 border border-gray-300/50 dark:border-gray-600/50 rounded-xl focus:border-transparent dark:text-white"
          />
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <span className="text-sm text-gray-600 dark:text-gray-400">
            Showing {formatCount(shown.length)} of {formatCount(payees.length)} payees
          </span>
          {/* Only when there are some: a nil count is not news, it is noise. */}
          {hiddenCount > 0 && (
            <span className="text-sm text-gray-500 dark:text-gray-400">
              {formatCount(hiddenCount)} hidden — bring {hiddenCount === 1 ? 'it' : 'them'} back
              from “Dismissed suggestions” below.
            </span>
          )}
          <button
            type="button"
            onClick={selectAllShown}
            disabled={shown.length === 0}
            className="px-3 py-1.5 text-xs font-medium rounded-lg border border-gray-300 dark:border-gray-600 text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-700 transition-colors disabled:opacity-50"
          >
            Select all shown ({formatCount(shown.length)})
          </button>
          {selected.size > 0 && (
            <button
              type="button"
              onClick={() => setSelected(new Set())}
              className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium rounded-lg border border-gray-300 dark:border-gray-600 text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-700 transition-colors"
            >
              <XIcon size={12} />
              Clear selection
            </button>
          )}
          <div className="w-full md:w-auto md:ml-auto grid grid-cols-2 md:flex items-center gap-2 md:gap-3">
            <span className="col-span-2 text-sm text-gray-600 dark:text-gray-400">
              {formatCount(selected.size)} selected ·{' '}
              {formatCount(selectedTransactionCount)} transaction
              {selectedTransactionCount === 1 ? '' : 's'}
            </span>
            <button
              type="button"
              onClick={hideSelected}
              disabled={selected.size === 0}
              aria-describedby="payee-bulk-help"
              className="px-4 py-2 text-sm font-medium rounded-lg border border-gray-300 dark:border-gray-600 text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-700 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
            >
              Don't offer these again
            </button>
            <button
              type="button"
              onClick={() => setRenameOpen(true)}
              disabled={selected.size === 0}
              aria-describedby="payee-bulk-help"
              className="px-4 py-2 text-sm font-medium rounded-lg bg-primary-action text-on-primary-action hover:bg-primary-action-hover transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
            >
              Rename selected…
            </button>
          </div>
        </div>

        {/* What each button does to the ticked rows, before either is pressed —
            one changes your transactions, the other changes only this page. */}
        <p id="payee-bulk-help" className="text-xs text-gray-500 dark:text-gray-400">
          <strong>Rename selected…</strong> gives every ticked payee one name, on every transaction
          behind it. <strong>Don't offer these again</strong> takes the ticked payees off this page
          — out of the list, out of the suggestions and out of the counts — and changes no
          transaction at all.
        </p>

        {/* ─ WHAT THE LAST RENAME DID, AND THE ONE PRESS THAT UNDOES IT ─────
            Above the list, outside it, and neutral: a rename that worked is
            not a warning, and the colour on this page is reserved for what
            needs attention (the amber below, and the failures inside this
            line). It cannot live in the list because the list is of PAYEES —
            the ones this batch renamed have just become one row with a new
            name, so an account of the change attached to them would move or
            vanish at the moment it is worth reading.
            A zero renders nothing, as everywhere: no batch, no line. */}
        {undoing !== null && (
          <p role="status" className="text-sm text-gray-500 dark:text-gray-400 tabular-nums">
            Putting back {formatCount(undoing.done)} of {formatCount(undoing.total)}…
          </p>
        )}
        {lastRename !== null && lastRename.renamed > 0 && (
          <p role="status" className="text-sm text-gray-700 dark:text-gray-200">
            <strong className="tabular-nums">{formatCount(lastRename.renamed)}</strong>{' '}
            transaction{lastRename.renamed === 1 ? '' : 's'} now read “{lastRename.name}”.{' '}
            {lastRename.previous.length > 0 && (
              <button
                type="button"
                onClick={() => void undoRename()}
                disabled={undoing !== null}
                // 44px of thumb below `sm` and the sentence's own height above
                // it: this is a word in a line of prose on a desktop, and the
                // one control on the page a phone user reaches for in a hurry.
                className="inline-flex items-center min-h-[44px] sm:min-h-0 underline underline-offset-2 font-medium text-gray-900 dark:text-white disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {/* One word, in flight or not: the line above says how far the
                    run has got, and a button that renamed itself mid-press
                    would be saying the same thing twice. */}
                Undo
              </button>
            )}
          </p>
        )}
        {undone !== null && (
          <p role="status" className="text-sm text-gray-700 dark:text-gray-200">
            {undone.restored > 0 && (
              <>
                <strong className="tabular-nums">{formatCount(undone.restored)}</strong>{' '}
                transaction{undone.restored === 1 ? ' is' : 's are'} back to the payee
                {undone.restored === 1 ? ' it' : 's they'} had.{' '}
              </>
            )}
            {/* Named, in the words of what is actually on those rows now —
                the consequence, not "3 failed". */}
            {undone.failed > 0 && (
              <span className="text-amber-700 dark:text-amber-400">
                {formatCount(undone.failed)} could not be put back and still
                read “{undone.name}”.
              </span>
            )}
          </p>
        )}

        {saveFailure && (
          <div
            role="alert"
            className="rounded-lg px-3 py-2 bg-amber-50 dark:bg-amber-900/20 text-amber-800 dark:text-amber-300"
          >
            <p className="text-sm">
              {saveFailure.saved === 0
                ? `Nothing was saved, so ${saveFailure.ifNotSaved}.`
                : `${formatCount(saveFailure.saved)} of `
                  + `${formatCount(saveFailure.saved + saveFailure.subjectKeys.length)} `
                  + 'were saved. The other '
                  + `${formatCount(saveFailure.subjectKeys.length)} were not, so they will be `
                  + 'back the next time this page opens.'}
            </p>
            <p className="mt-1 text-xs">Reason given: {saveFailure.reason}</p>
            <button
              type="button"
              onClick={() => void retrySave()}
              disabled={savingDismissal}
              className="mt-2 px-3 py-1.5 text-xs font-medium rounded-lg border border-amber-300 dark:border-amber-700 hover:bg-amber-100 dark:hover:bg-amber-900/40 transition-colors disabled:opacity-50"
            >
              {savingDismissal ? 'Saving…' : 'Try again'}
            </button>
          </div>
        )}

        {/* Virtualised: a full register can hold tens of thousands of distinct
            payees, and rendering them all is what would freeze the tab.
            ─ WHY h-full IS NOT DECORATION ──────────────────────────────────
            The height on this wrapper is the only definite one in the column,
            and a virtualised list is measured, not laid out: AutoSizer asks the
            browser how tall its parent is and renders NOTHING while the answer
            is zero. VirtualizedTable's own root is `flex flex-col` with an AUTO
            height, so without h-full it never claims the 560px above it, its
            flex-1 list child resolves against a content height of nothing, and
            the measurement comes back 0 — which is a table that says "9,137
            payees" over a completely empty body. Under fifty rows the same
            omission fails the other way: the plain list grows to its content,
            overflows this box (which does not clip), and paints straight over
            the "Dismissed suggestions" section beneath it. Both were on screen
            in the owner's report. */}
        {onPhone && (
          <label className="flex items-center gap-2 text-sm text-gray-600 dark:text-gray-400">
            <span className="whitespace-nowrap">Order by</span>
            <select
              value={`${sortField} ${sortDirection}`}
              onChange={(e) => {
                const chosen = PHONE_ORDERS.find(o => `${o.field} ${o.direction}` === e.target.value);
                if (chosen === undefined) return;
                setSortField(chosen.field);
                setSortDirection(chosen.direction);
              }}
              className="flex-1 min-w-0 px-3 py-2 rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-900 text-gray-900 dark:text-white"
            >
              {PHONE_ORDERS.map(({ field, direction, label }) => (
                <option key={`${field} ${direction}`} value={`${field} ${direction}`}>{label}</option>
              ))}
            </select>
          </label>
        )}
        <div style={{ height: LIST_HEIGHT }}>
          <VirtualizedTable
            items={sortedShown}
            columns={columns}
            getItemKey={(payee: PayeeSummary) => payee.description}
            onRowClick={(payee: PayeeSummary) => toggle(payee.description)}
            rowHeight={!onPhone ? 56 : activeCluster === null ? PHONE_ROW_HEIGHT : PHONE_ROW_HEIGHT_LEAVING_OUT}
            selectedItems={selected}
            // Click a header to order by it, click it again to turn it round.
            // Selection is held by payee TEXT, not by row position, so it
            // survives every re-sort untouched.
            onSort={(column: string, direction: 'asc' | 'desc') => {
              if (!isPayeeSortField(column)) return;
              setSortField(column);
              setSortDirection(direction);
            }}
            sortColumn={sortField}
            sortDirection={sortDirection}
            className="h-full"
            // A ticked row drops its zebra stripe, so it needs a colour of its
            // own or selection becomes invisible while scrolling. The house
            // selected pair, not a stock blue (ruling, 28 Aug 2026): navy at a
            // tenth on light, a lifted grey surface on dark.
            rowClassName={(payee: PayeeSummary) =>
              selected.has(payee.description) ? 'bg-primary/10 dark:bg-gray-700/50' : ''
            }
            // Three different nothings, and they are not interchangeable
            // (DESIGN_PASS §4): a ledger with no payees in it yet, a list whose
            // payees have all been put away, and a search that matched none of
            // the payees sitting right there.
            emptyContent={
              everyPayee.length === 0 ? (
                <EmptyState
                  // No remedy control, for the same reason the audit trail has
                  // none: this page does not CREATE payees, it tidies the ones
                  // your transactions already carry. The button that fixes this
                  // is on another screen entirely, and a page that grew a
                  // router dependency to point at it would be decorating the
                  // sentence rather than shortening the trip.
                  title="No payees to tidy yet"
                  description="Payees are the descriptions on your transactions, gathered up and counted. Until something lands in an account there is nothing here to merge or rename."
                />
              ) : payees.length === 0 ? (
                <EmptyState
                  // Not a FilteredEmptyState: there is no ONE control that
                  // undoes this. Dismissals are let go of individually, in the
                  // "Dismissed suggestions" section already on this page, so
                  // the count is what this state owes the user — a [Clear] that
                  // restored everything would be a bulk action invented for the
                  // sake of a button.
                  title="Every payee is hidden"
                  description={
                    <>
                      <span className="font-medium text-gray-900 dark:text-gray-100 tabular-nums">
                        {formatCount(everyPayee.length)}
                      </span>
                      {` ${everyPayee.length === 1 ? 'payee is' : 'payees are'} still on your transactions — they are just off this page. Bring one back from “Dismissed suggestions” below.`}
                    </>
                  }
                />
              ) : (
                <FilteredEmptyState
                  title="No payees match your search"
                  hiddenCount={payees.length}
                  scope="payees"
                  filters={[`Search: ${query.trim()}`]}
                  onClear={() => setQuery('')}
                />
              )
            }
          />
        </div>

        <DismissedPayeeSuggestions
          dismissals={payeeDismissals}
          onRestore={dismissal => void handleRestore(dismissal)}
          restoringKey={restoringKey}
          className="pt-4 border-t border-gray-200 dark:border-gray-700"
        />
      </div>

      <RenamePayeesModal
        isOpen={renameOpen}
        onClose={() => setRenameOpen(false)}
        selected={selectedPayees}
        onRenamed={handleRenamed}
      />

    </PageWrapper>
  );
}
