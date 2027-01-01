import { useState, useMemo, useEffect, useCallback, useId, Suspense } from 'react';
import { useNavigate, useLocation, useSearchParams } from 'react-router-dom';
import { preserveDemoParam } from '../utils/navigation';
import { OPEN_PARAM, OPEN_BUDGET_WIZARD } from '../utils/pageOpenLink';
import { useApp } from '../contexts/AppContextSupabase';
import { useCurrencyDecimal } from '../hooks/useCurrencyDecimal';
import { useMediaQuery } from '../hooks/useMediaQuery';
import { useNotifications, type BudgetAlert } from '../contexts/NotificationContext';
import { useToast } from '../contexts/ToastContext';
import { BellIcon, ChevronDownIcon, ChevronRightIcon } from '../components/icons';
import TrendArrow from '../components/TrendArrow';
import { EditIcon, DeleteIcon } from '../components/icons';
import { IconButton } from '../components/icons/IconButton';
import BudgetModal from '../components/BudgetModal';
import BudgetCycleHistory from '../components/BudgetCycleHistory';
import SpendingAlerts from '../components/SpendingAlerts';
import type { Budget } from '../types';
import PageWrapper from '../components/PageWrapper';
import { lazyWithRecovery } from '../utils/lazyWithRecovery';
import { WholePoundsScope, WholePoundsToggle } from '../contexts/WholePoundsContext';
import { NegativesInRedToggle, useNegativeTone } from '../contexts/NegativesInRedContext';
import PageTip from '../components/PageTip';
import MoreDots from '../components/MoreDots';
import EmptyState from '../components/EmptyState';
import { foreignCurrencyAccountIds } from '../utils/budgetSpending';
import { useFlowConvert } from '../hooks/useFlowConvert';
import { useHistoricalAccounts } from '../hooks/useHistoricalAccounts';
import { evaluateBudgets } from '../utils/budgetEvaluation';
import type { BudgetPeriodName } from '../utils/budgetPeriods';
import { budgetPace, describeBudgetMeasure, describeBudgetWindow, describeLastPaid, paceDifference } from '../utils/budgetPace';
import { measureBudget } from '../utils/budgetView';
import BudgetViewChoice from '../components/budget/BudgetViewChoice';
import ReportDrillModal, { type ReportDrillTarget } from '../components/reports/ReportDrillModal';
import { expandSplitTransactions } from '../utils/transactionSplits';
import { useBudgetView } from '../hooks/useBudgetView';
import { useMutedBudgets } from '../hooks/useMutedBudgets';
import { useBudgetAlertView } from '../hooks/useBudgetAlertView';
import { alertPeriodWords, bandOf } from '../utils/budgetAlerts';
import { toDecimal } from '../utils/decimal';
import type { DecimalInstance } from '../utils/decimal';
import { formatDecimal } from '../utils/decimal-format';
import { SkeletonCard, SkeletonText } from '../components/loading/Skeleton';
import { compareText } from '../utils/localeFormat';
import { askToConfirm } from '../utils/askUser';

/**
 * The bulk setup flow, off the main chunk.
 *
 * It carries a whole grid, twelve months of aggregation and its own confirm
 * step, and most sessions on this page never open it — so it is fetched when
 * somebody asks for it, through the app's chunk-recovery loader (a stale
 * deploy's missing chunk retries rather than white-screening).
 */
const BudgetWizard = lazyWithRecovery(() => import('../components/BudgetWizard'));

export default function Budget() {
  // The whole-pounds scope must sit above every useCurrencyDecimal call,
  // including this page's own — hence the thin shell (owner, 19 Aug:
  // page-specific decimal display).
  return (
    <WholePoundsScope page="budget">
      <BudgetView />
    </WholePoundsScope>
  );
}

function BudgetView() {
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams] = useSearchParams();
  const [isModalOpen, setIsModalOpen] = useState(false);
  /**
   * The evidence-first setup screen (owner's spec, 29 Aug), which since 1 Sep
   * 2026 has an ADDRESS: `/budget?open=wizard`, so a surface that recommends
   * setting budgets up can land on the thing rather than on a sentence about a
   * button. Read once here and only here — the parameter says how the page was
   * opened, not what it must keep doing, so closing the wizard closes it. Any
   * other value opens nothing (see utils/pageOpenLink).
   */
  const [isSetupOpen, setIsSetupOpen] = useState(
    () => searchParams.get(OPEN_PARAM) === OPEN_BUDGET_WIZARD
  );
  const [editingBudget, setEditingBudget] = useState<Budget | null>(null);
  /**
   * §12 (owner, 23 Aug): ONE budgeting approach — the traditional page IS
   * Budget. Envelope and Zero-Based are retired; Templates, Rollover and
   * Alerts folded in as features below the budgets, each a collapsed section
   * that mounts only when opened. No tab strip: a first-time user is never
   * asked to choose between budgeting philosophies before they have a
   * single budget. Templates left on 1 Sep 2026 (the wizard's job) and
   * Rollover on 7 Nov 2026 (a per-budget mode in the editor, derived rather
   * than applied by hand), so the one fold left is Alerts.
   */
  const [openFeatures, setOpenFeatures] = useState<Set<'alerts'>>(new Set());
  const toggleFeature = (key: 'alerts'): void =>
    setOpenFeatures(previous => {
      const next = new Set(previous);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  /**
   * Which cards have their history open (owner, 7 Nov 2026: "how this budget
   * did in each past cycle"). Per card, mounted only when opened — the walk
   * over the cycles is a cost the page pays only for the card that asks.
   */
  const [openHistories, setOpenHistories] = useState<Set<string>>(new Set());
  const toggleHistory = (id: string): void =>
    setOpenHistories(previous => {
      const next = new Set(previous);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const isPhoneWidth = useMediaQuery('(max-width: 639.98px)');
  /** Two cards a row on an iPad held upright leaves a name no room beside three buttons. */
  const buttonsBehindDots = useMediaQuery('(max-width: 1023.98px)');
  const [showMoreControls, setShowMoreControls] = useState(false);
  const controlsId = useId();
  const moreControlsId = `${controlsId}-more`;
  // On a phone a card's Active, Edit and Delete open from its own dots, one
  // card at a time, as an account's do.
  const [budgetWithActions, setBudgetWithActions] = useState<string | null>(null);
  const { formatCurrency, displayCurrency } = useCurrencyDecimal();
  // "Negatives in red" (owner, 14 Nov 2026): one setting for the whole app.
  // Nearly every figure here already has a colour with a meaning — over or
  // under, remaining — and keeps it. What follows the setting is the plain
  // figure that can fall below zero: an overspend carried into a period, and
  // a total that a large enough carry has turned negative.
  const negativeTone = useNegativeTone();
  const formatPercentage = (value: number | DecimalInstance, decimals: number = 0) => {
    return formatDecimal(value, decimals);
  };

  // Get data from context
  const { budgets, updateBudget, deleteBudget, transactions, transactionSplits, categories, accounts, unreadAtBoot, isLoading } = useApp();
  // Not "none yet": they could not be read, so nothing here offers to make one.
  const budgetsUnread = unreadAtBoot.includes('budgets');
  const { checkBudgetAlerts, alertThreshold } = useNotifications();
  const [mutedBudgets] = useMutedBudgets();
  const { showError } = useToast();

  // One evaluation instant for the whole page: every card, caption and total
  // describes the same "now".
  const evaluatedAt = useMemo(() => new Date(), []);

  // How a long budget is read (owner, 10 Nov 2026) — the Dashboard's Key
  // Budgets cog holds the same setting. See utils/budgetView.
  const [budgetView, setBudgetView] = useBudgetView();
  // What the warnings are about: the same, unless Settings says otherwise.
  const [chosenAlertView] = useBudgetAlertView();
  const alertView = chosenAlertView ?? budgetView;

  // A row on an account in another currency counts at its own day's rate, as in
  // the reports. With no rate it is left out, and the card says so.
  const historicalAccounts = useHistoricalAccounts(accounts);
  const convert = useFlowConvert(historicalAccounts);
  const foreignAccountIds = useMemo(
    () => foreignCurrencyAccountIds(historicalAccounts, displayCurrency),
    [historicalAccounts, displayCurrency]
  );

  // ONE evaluation per budget — window, group roll-up, legacy category
  // healing, the carry its mode allows, netting — from utils/budgetEvaluation,
  // which the Dashboard's Budget Status card reads too, so the two can never
  // show the same budget as two different figures again. `remaining` is
  // UNCLAMPED: an overspent budget must read "over budget by £30.00" rather
  // than "£0.00 remaining" while the page total says something else.
  const budgetsWithSpent = useMemo(() => {
    return evaluateBudgets(
      budgets.filter((budget): budget is Budget => budget !== null && budget !== undefined),
      { transactions, transactionSplits, categories, foreignAccountIds, convert, now: evaluatedAt }
    ).map(evaluated => {
      const { budget, effectiveAmount, carriedIn, carriedFrom, receivedIn, receivedFrom, rolloverTo, spent, percentage, remaining, window, excludedForeignCount, includesConverted, lastPaidOn } = evaluated;
      // What the CARD draws: the budget under the chosen reading. The fields
      // beside it stay the whole period's — the totals at the top of the
      // page, the alerts and the carry are statements about the period.
      const measure = measureBudget(evaluated, budgetView);
      const warned = measureBudget(evaluated, alertView);
      // How far through its window the budget is, and spending against that
      // pace (owner, 5 Nov 2026): a year read on day five and on day 360 used
      // to show the same bar. See utils/budgetPace.
      const pace = budgetPace(window, evaluatedAt);
      return {
        ...budget,
        effectiveAmount,
        carriedIn,
        carriedFrom,
        receivedIn,
        receivedFrom,
        rolloverTo,
        spent: spent.toNumber(),
        percentage,
        remaining: remaining.toNumber(),
        periodLabel: window.label,
        window,
        pace,
        paceDifference: paceDifference(effectiveAmount, spent, pace),
        excludedForeignCount,
        includesConverted,
        lastPaid: describeLastPaid(lastPaidOn, evaluatedAt),
        shown: {
          allowance: measure.allowance.toNumber(),
          spent: measure.spent.toNumber(),
          remaining: measure.remaining.toNumber(),
          percentage: measure.percentage,
          caption: describeBudgetMeasure(window, measure),
          /** A shorter reading than the whole period is on the card. */
          short: measure.view !== 'period',
          // What a click on the figure opens: the rows this spend was summed
          // from, and the days they fall in — under the SAME reading the card
          // is drawing, so the list can never total something else.
          rowIds: measure.rowIds,
          start: measure.start,
          end: measure.end,
        },
        warned: {
          allowance: warned.allowance.toNumber(),
          spent: warned.spent.toNumber(),
          remaining: warned.remaining.toNumber(),
          percentage: warned.percentage,
          caption: describeBudgetMeasure(window, warned),
          when: alertPeriodWords(warned, window),
        },
        hasMonths: evaluated.months !== null,
      };
    });
  }, [budgets, transactions, transactionSplits, categories, foreignAccountIds, convert, evaluatedAt, budgetView, alertView]);

  /**
   * THE TRANSACTIONS BEHIND A CARD'S "SPENT" (owner, 14 Nov 2026): "we should
   * be able to 'click' on a budget and see the transactions that make up what
   * is showing as spent, whatever that period is". The Dashboard's budget card
   * has answered a click this way since 15 Oct; the page the budgets live on
   * answered it with nothing.
   *
   * The same drill, fed the same way: the rows the evaluation COUNTED, by id,
   * for the reading on the card — so far, this month, or the whole period —
   * so the list sums to the figure that was clicked and to no other. The
   * title says the days, because "whatever that period is" is the question.
   */
  const [budgetDrill, setBudgetDrill] = useState<ReportDrillTarget | null>(null);
  const openBudgetDrill = useCallback(
    (label: string, shown: { rowIds: ReadonlySet<string>; start: Date; end: Date; spent: number }): void => {
      setBudgetDrill({
        title: `${label} — ${describeBudgetWindow({ start: shown.start, end: shown.end })}`,
        bucket: 'expense',
        rows: expandSplitTransactions(transactions, transactionSplits).filter(row => shown.rowIds.has(row.id)),
        total: shown.spent,
      });
    },
    [transactions, transactionSplits]
  );

  const categoryNameById = useMemo(() => {
    const map = new Map<string, string>();
    categories.forEach(category => {
      if (category?.id) {
        map.set(category.id, category.name);
      }
      if (category?.name) {
        map.set(category.name, category.name);
      }
    });
    return map;
  }, [categories]);

  /**
   * WHAT ORDER THE CARDS COME IN (owner, 29 Aug: "They just look like a
   * jumbled mess. Either they have to be alphabetically as a minimum, or the
   * option to sort by category group?").
   *
   * They were in creation order, which is the order the rows happened to be
   * written and no order at all to read — on a page of twenty cards it makes
   * finding one a scan of the whole grid.
   *
   * Grouped is the DEFAULT because it is how the rest of the app arranges
   * categories, and because a budget is a property of its category: Food
   * Related Costs' budgets sit together, the way they do in the tree and on
   * the setup screen. Within a group, and everywhere else, A–Z. The other
   * two orders answer questions the grid cannot otherwise: which am I
   * closest to blowing, and which is the biggest commitment.
   */
  const [budgetOrder, setBudgetOrder] = useState<'group' | 'az' | 'used' | 'largest'>('group');

  /** A leaf's group name, for ordering — '' for anything with no parent. */
  const groupNameOfCategory = useCallback((categoryId: string): string => {
    const category = categories.find(c => c.id === categoryId);
    if (!category?.parentId) return '';
    return categories.find(c => c.id === category.parentId)?.name ?? '';
  }, [categories]);

  type BudgetWithLegacyCategory = Budget & { category?: string };
  const getBudgetCategoryLabel = useCallback((budget: Budget) => {
    const legacyCategory = (budget as BudgetWithLegacyCategory).category;
    const categoryKey = budget.categoryId ?? legacyCategory ?? '';
    return categoryNameById.get(categoryKey) ?? budget.name ?? (categoryKey || 'Budget');
  }, [categoryNameById]);

  /** Each budget's label by its id — for naming the budget a surplus went to or came from. */
  const budgetLabelById = useMemo(() => {
    const map = new Map<string, string>();
    budgets.forEach(budget => {
      if (budget?.id) map.set(budget.id, getBudgetCategoryLabel(budget));
    });
    return map;
  }, [budgets, getBudgetCategoryLabel]);

  /**
   * The cards in the chosen order — see `budgetOrder`. Sorted on a COPY, so
   * the memo above stays the single computation of what each budget has
   * spent and this only ever rearranges it.
   */
  const orderedBudgets = useMemo(() => {
    const label = (b: Budget): string => getBudgetCategoryLabel(b).toLocaleLowerCase();
    const byName = (a: Budget, b: Budget): number => compareText(label(a), label(b));
    const rows = [...budgetsWithSpent];
    switch (budgetOrder) {
      case 'az':
        return rows.sort(byName);
      case 'used':
        // Most-spent first: the one about to overflow is the one to see.
        return rows.sort((a, b) => (b.shown.percentage - a.shown.percentage) || byName(a, b));
      case 'largest':
        return rows.sort((a, b) =>
          b.effectiveAmount.comparedTo(a.effectiveAmount) || byName(a, b));
      default: {
        // Group A–Z, then leaf A–Z inside it. A budget whose category has no
        // group sorts last rather than first: an unplaceable row belongs at
        // the end of a list, not at the head of it.
        const group = (b: Budget): string => {
          const legacy = (b as BudgetWithLegacyCategory).category;
          const name = groupNameOfCategory(b.categoryId ?? legacy ?? '');
          return name === '' ? '\uffff' : name.toLocaleLowerCase();
        };
        return rows.sort((a, b) => compareText(group(a), group(b)) || byName(a, b));
      }
    }
  }, [budgetsWithSpent, budgetOrder, getBudgetCategoryLabel, groupNameOfCategory]);

  // What can be warned about. A budget that has finished, or has not begun, is
  // not: its figure is history or nothing. The figures are the cards' own
  // evaluation, over the stretch chosen for warnings in Settings.
  const warnable = useMemo(
    () => budgetsWithSpent
      .filter(budget => budget.isActive && !budget.window.ended && !budget.window.notStarted)
      .map(budget => ({
        id: budget.id,
        label: getBudgetCategoryLabel(budget) || 'Unknown',
        excludesForeign: budget.excludedForeignCount > 0,
        ...budget.warned
      })),
    [budgetsWithSpent, getBudgetCategoryLabel]
  );

  useEffect(() => {
    const alerts: BudgetAlert[] = [];
    for (const budget of warnable) {
      const band = mutedBudgets.has(budget.id) ? null : bandOf(budget.percentage, alertThreshold);
      if (band === null) continue;
      alerts.push({
        budgetId: budget.id,
        categoryName: budget.label,
        percentage: Math.round(budget.percentage),
        spent: budget.spent,
        budget: budget.allowance,
        when: budget.when,
        excludesForeign: budget.excludesForeign,
        type: band === 'over' ? 'danger' : 'warning'
      });
    }
    if (alerts.length > 0) checkBudgetAlerts(alerts);
  }, [warnable, mutedBudgets, alertThreshold, checkBudgetAlerts]);

  // The "New Budget" shortcut lands on /budget?action=add, as the Accounts
  // page's does on its own. Read and taken off the address, so a reload or
  // Back does not open the form again.
  useEffect(() => {
    const params = new URLSearchParams(location.search);
    if (params.get('action') !== 'add') return;
    setEditingBudget(null);
    setIsModalOpen(true);
    params.delete('action');
    navigate({ pathname: location.pathname, search: params.toString() }, { replace: true });
  }, [location.pathname, location.search, navigate]);

  const handleEdit = (budget: Budget) => {
    setEditingBudget(budget);
    setIsModalOpen(true);
  };

  const handleModalClose = () => {
    setIsModalOpen(false);
    setEditingBudget(null);
  };

  /**
   * Awaited, with the failure shown.
   *
   * These two are page actions rather than a form, so there is no modal to
   * hold open — but the silence was the same: the write was launched and
   * forgotten, and a refusal left the row looking exactly as it had before,
   * with nothing said. The context leaves its own state alone when the write
   * throws, so the card still shows the truth; the toast supplies the reason
   * it did not change.
   */
  const handleToggleActive = async (budgetId: string, currentStatus: boolean | undefined): Promise<void> => {
    try {
      await updateBudget(budgetId, { isActive: !currentStatus });
    } catch (error) {
      showError(error);
    }
  };

  const handleDelete = async (budget: Budget): Promise<void> => {
    const confirmed = await askToConfirm({
      title: 'Delete budget',
      body: `Delete the budget for ${getBudgetCategoryLabel(budget)}? Its transactions stay as they are.`,
      confirmLabel: 'Delete',
      destructive: true
    });
    if (!confirmed) return;
    try {
      await deleteBudget(budget.id);
    } catch (error) {
      showError(error);
    }
  };

  const getProgressColor = (percentage: number) => {
    if (percentage >= 100) return 'bg-red-500';
    if (percentage >= 80) return 'bg-yellow-500';
    return 'bg-green-500';
  };

  /**
   * THE TOTALS, ONE SET PER RHYTHM (owner, 5 Nov 2026).
   *
   * Summed from exactly what the cards show — the effective amount (plan plus
   * carry) and the same spend — so the header can never contradict them. But
   * never ACROSS rhythms: a month's allowance added to a year's is a figure
   * that is nobody's budget, and a page holding both used to print exactly
   * that as "Total Budgeted". A page with one rhythm reads as it always did,
   * captioned with the rhythm; a page with two lists each on its own line.
   *
   * A FINISHED budget is left out: its allowance was for days that are over,
   * and adding it to this period's total would print a figure that is nobody's
   * budget today. One that has not started stays in — it is a commitment made,
   * and the card beside it says when it begins.
   */
  const rhythmTotals = useMemo(() => {
    const active = budgetsWithSpent.filter(b => b && b.isActive !== false && !b.window.ended);
    const order: BudgetPeriodName[] = ['weekly', 'biweekly', 'monthly', 'quarterly', 'yearly', 'custom', 'every'];
    return order.flatMap(period => {
      const rows = active.filter(b => b.window.period === period);
      if (rows.length === 0) return [];
      // A rhythm is a WINDOW LABEL, not a period name: "every 2 months" and
      // "every 6 weeks" are both 'every' and are two rhythms, each its own
      // line, in the order the labels read.
      const labels = [...new Set(rows.map(b => b.window.label))].sort(compareText);
      return labels.map(label => {
        const ofLabel = rows.filter(b => b.window.label === label);
        const budgeted = ofLabel.reduce((sum, b) => sum.plus(b.effectiveAmount), toDecimal(0));
        const spent = ofLabel.reduce((sum, b) => sum.plus(toDecimal(b.spent || 0)), toDecimal(0));
        return { period, label, budgeted, spent, remaining: budgeted.minus(spent) };
      });
    });
  }, [budgetsWithSpent]);

  /**
   * `tone` colours a total by its sign where that is asked for (Remaining),
   * neutral at zero — £0.00 in green reads as good news on a page with
   * nothing set up.
   */
  const totalColour = (value: DecimalInstance, tone: 'plain' | 'signed' = 'plain'): string =>
    tone === 'plain' || value.isZero()
      ? negativeTone(value.toNumber(), 'text-gray-900 dark:text-white')
      : value.greaterThan(0) ? 'text-green-600 dark:text-green-400' : 'text-red-600 dark:text-red-400';

  /**
   * One of the three summary cards' figures: the single rhythm's total, big,
   * or one line per rhythm when the page holds more than one.
   */
  const renderTotal = (
    pick: (total: (typeof rhythmTotals)[number]) => DecimalInstance,
    tone: 'plain' | 'signed' = 'plain'
  ): React.JSX.Element => {
    if (rhythmTotals.length === 1) {
      const value = pick(rhythmTotals[0]);
      return (
        <>
          <p className={`text-page font-bold ${totalColour(value, tone)}`}>{formatCurrency(value)}</p>
          <p className="text-xs text-gray-500 dark:text-gray-400">{rhythmTotals[0].label} budgets</p>
        </>
      );
    }
    return (
      <dl className="grid gap-0.5">
        {rhythmTotals.map(total => {
          const value = pick(total);
          return (
            <div key={total.label} className="flex items-baseline justify-between gap-3">
              <dt className="text-xs text-gray-500 dark:text-gray-400">{total.label}</dt>
              <dd className={`text-card font-bold tabular-nums ${totalColour(value, tone)}`}>{formatCurrency(value)}</dd>
            </div>
          );
        })}
      </dl>
    );
  };

  // The arrows beside Spent and Remaining answer to the whole page's sign.
  const totalSpentValue = rhythmTotals.reduce((sum, t) => sum.plus(t.spent), toDecimal(0)).toNumber();
  const totalRemainingValue = rhythmTotals.reduce((sum, t) => sum.plus(t.remaining), toDecimal(0)).toNumber();

  // The feature folds are furniture for content that doesn't exist until a
  // budget does (Claude Design 22 Aug §7) — the summary trio stands down
  // over the empty page, and the folds answer to the same rule.
  const featuresEarned = !isLoading && budgets.length > 0;

  // Only worth offering once there is a grid to arrange. One card in an order
  // is not an order.
  const orderChoice = budgetsWithSpent.length > 1 ? (
    <div className="flex min-w-0 flex-1 items-center gap-2 sm:mr-auto sm:flex-none">
      <label htmlFor="budget-order" className="text-dense text-gray-500 dark:text-gray-400">
        Order
      </label>
      <select
        id="budget-order"
        value={budgetOrder}
        onChange={e => setBudgetOrder(e.target.value as typeof budgetOrder)}
        className="min-w-0 flex-1 px-3 py-1.5 text-sm rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-700 text-gray-900 dark:text-white sm:flex-none"
      >
        <option value="group">By category group</option>
        <option value="az">A–Z</option>
        <option value="used">Most used first</option>
        <option value="largest">Largest budget first</option>
      </select>
    </div>
  ) : null;

  // Offered only when some budget HAS months to be read by.
  const viewChoice = budgetsWithSpent.some(b => b.hasMonths)
    ? <BudgetViewChoice id="budget-view" view={budgetView} onChange={setBudgetView} />
    : null;

  // The evidence-first way in (owner, 29 Aug): a budget set against what you
  // actually spent beats one guessed at a blank box. Offered BESIDE the
  // single-budget button rather than instead of it — the two answer different
  // questions, "set them all up" and "add this one".
  const setUpButton = (
    <button
      onClick={() => setIsSetupOpen(true)}
      className="inline-flex items-center justify-center gap-2 px-4 py-2 border border-line dark:border-gray-600 text-gray-700 dark:text-gray-200 text-body font-medium rounded-lg hover:bg-gray-50 dark:hover:bg-gray-700 transition-colors"
      title="Set budgets against what you actually spent"
    >
      Set up budgets
    </button>
  );

  // ON A PHONE the order of the list sits under the totals, right above the
  // list, and the rest is behind More, as on the Dashboard. With too few
  // budgets to order, setting them up is what the row offers instead.
  const phoneControls = (
    <div className="space-y-2">
      <div className="flex items-center gap-2">
        {orderChoice ?? <div className="flex flex-1 [&>button]:flex-1">{setUpButton}</div>}
        <button
          type="button"
          onClick={() => setShowMoreControls(!showMoreControls)}
          aria-expanded={showMoreControls}
          aria-controls={showMoreControls ? moreControlsId : undefined}
          className="shrink-0 inline-flex items-center gap-1.5 px-3 py-1.5 text-sm font-medium rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-gray-200 transition-colors"
        >
          More
          <span className="sr-only"> controls: how budgets are read and shown</span>
          {showMoreControls ? <ChevronDownIcon size={14} /> : <ChevronRightIcon size={14} />}
        </button>
      </div>
      {showMoreControls && (
        <div id={moreControlsId} className="grid gap-2">
          {viewChoice}
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
            <NegativesInRedToggle />
            <WholePoundsToggle />
          </div>
          {orderChoice && setUpButton}
        </div>
      )}
    </div>
  );

  // The three totals side by side: as three cards they filled the phone's
  // screen before the first budget. The rhythms still never add up together.
  const phoneTotals = (
    <div className="bg-white dark:bg-gray-800 rounded-lg border border-line dark:border-gray-700 px-4 py-3">
      <table className="w-full table-fixed text-right" aria-label="Budget totals">
        <thead>
          <tr className="text-xs text-gray-500 dark:text-gray-400">
            <th scope="col" className="text-left font-normal">Budgeted</th>
            <th scope="col" className="font-normal">Spent</th>
            <th scope="col" className="font-normal">Remaining</th>
          </tr>
        </thead>
        {rhythmTotals.map(total => (
          <tbody key={total.label}>
            <tr>
              <th scope="rowgroup" colSpan={3} className="pt-1.5 text-left text-xs font-normal text-gray-500 dark:text-gray-400">
                {total.label}
              </th>
            </tr>
            <tr className="text-[length:clamp(0.8125rem,4vw,1rem)] font-bold tabular-nums [overflow-wrap:anywhere]">
              <td className={`text-left ${totalColour(total.budgeted)}`}>{formatCurrency(total.budgeted)}</td>
              <td className={totalColour(total.spent)}>{formatCurrency(total.spent)}</td>
              <td className={totalColour(total.remaining, 'signed')}>{formatCurrency(total.remaining)}</td>
            </tr>
          </tbody>
        ))}
      </table>
    </div>
  );

  return (
    <PageWrapper
      title="Budget"
      rightContent={budgetsUnread ? undefined : (
        <div className="flex items-center gap-2">
        {!isPhoneWidth && setUpButton}
        <button
          onClick={() => setIsModalOpen(true)}
          className="inline-flex items-center gap-2 whitespace-nowrap px-4 py-2 bg-[#1a2332] text-white text-body font-medium rounded-lg hover:bg-[#2d3a4d] transition-colors shadow-sm"
          title="Create a budget"
        >
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
            <path d="M12 5v14M5 12h14" />
          </svg>
          {/* The empty state's words (Claude Design 22 Aug §7): two labels for
              one action — "+ Add Budget" here, "+ Create a budget" there —
              were two primaries in two cases on one page. */}
          Create a budget
        </button>
        </div>
      )}
    >

      {!isPhoneWidth && (
        <div className="flex flex-wrap items-center justify-end gap-3 mb-2">
          {orderChoice}
          {viewChoice}
          <NegativesInRedToggle />
          <WholePoundsToggle />
        </div>
      )}
      {/* The budgets — the page itself. */}
      {(
        <div className="grid gap-3 sm:gap-6">
        {/* Summary Cards — HIDDEN WHILE THERE ARE NO BUDGETS (Claude Design,
            22 Aug §3). Three £0.00 cards above "no budgets yet" are furniture
            for data that isn't there — the same finding as the column strip
            over an empty table, and the empty state below should be the first
            thing the page says. Skeletons still show while loading, because a
            loading page doesn't yet know it is empty. */}
        {isPhoneWidth && !isLoading && rhythmTotals.length > 0 && phoneTotals}
        {isPhoneWidth && !isLoading && !budgetsUnread && phoneControls}
        {(isLoading || (budgets.length > 0 && !isPhoneWidth)) && (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="bg-white dark:bg-gray-800 rounded-lg border border-line dark:border-gray-700 p-6">
          <div className="flex items-center justify-between">
            <div>
              {/* No banknote. See the Investments summary cards — a picture of
                  money beside a money figure is the label twice. */}
              <p className="text-gray-600 dark:text-gray-400 text-body">Total Budgeted</p>
              {isLoading ? <SkeletonText className="w-32 h-8" /> : renderTotal(total => total.budgeted)}
            </div>
          </div>
        </div>

        <div className="bg-white dark:bg-gray-800 rounded-lg border border-line dark:border-gray-700 p-6">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-gray-600 dark:text-gray-400 text-body">Total Spent</p>
              {isLoading ? <SkeletonText className="w-32 h-8" /> : renderTotal(total => total.spent)}
            </div>
            {/* Through the shared rule, not a copy of it: this was an
                unconditional red falling arrow, so £0.00 spent wore a claim
                of money going out — the dashboard's 16 Aug zero-arrow fix
                landing on one surface and not its sibling (Claude Design,
                22 Aug §2). Flow direction: spending points down. */}
            <TrendArrow value={totalSpentValue} direction="down" size={24} />
          </div>
        </div>

        <div className="bg-white dark:bg-gray-800 rounded-lg border border-line dark:border-gray-700 p-6">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-gray-600 dark:text-gray-400 text-body">Total Remaining</p>
              {/* Neutral at zero: £0.00 remaining in green "reads as good news
                  on a page where nothing has been set up" (§2). */}
              {isLoading ? <SkeletonText className="w-32 h-8" /> : renderTotal(total => total.remaining, 'signed')}
            </div>
            {/* Sign-driven: headroom points up, overspend points down. */}
            <TrendArrow value={totalRemainingValue} size={24} />
          </div>
        </div>
        </div>
        )}

        {/* Budgets List */}
        <div className="sm:pt-4">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 sm:gap-4">
        {isLoading ? (
          <>
            <SkeletonCard className="h-48" />
            <SkeletonCard className="h-48" />
            <SkeletonCard className="h-48" />
            <SkeletonCard className="h-48" />
          </>
        ) : orderedBudgets.map(budget => budget && (
          <div
            key={budget.id}
            className={`bg-white dark:bg-gray-800 rounded-lg border border-line dark:border-gray-700 p-4 sm:p-6 ${
              budget.isActive === false ? 'opacity-60' : ''
            }`}
          >
            <div className="mb-1 flex flex-wrap items-start justify-between sm:mb-4 lg:flex-nowrap">
              <div className="min-w-0 flex-1 lg:flex-initial">
                <h3 className="text-card font-semibold text-gray-900 dark:text-white">
                  {getBudgetCategoryLabel(budget)}
                </h3>
                <p className="text-body text-gray-600 dark:text-gray-400">
                  {/* The budget's ACTUAL period — a weekly or quarterly budget
                      used to be captioned "Yearly" because anything that was
                      not monthly fell through to the same branch — AND the
                      exact days it covers right now (owner, 5 Nov 2026: a card
                      that said "Yearly" never said which year, or from when). */}
                  {budget.shown.caption}
                  {/* Past its end date the card still shows what the last
                      period came to, and says in the caption that it is over —
                      a finished one-off among live cards must not read as this
                      month's. Neutral: finished needs no colour. */}
                  {budget.window.ended && ' · finished'}
                  {budget.isActive === false && ' (Inactive)'}
                </p>
              </div>
              {buttonsBehindDots && (
                <button
                  type="button"
                  onClick={() => setBudgetWithActions(open => (open === budget.id ? null : budget.id))}
                  aria-expanded={budgetWithActions === budget.id}
                  aria-controls={`${controlsId}-actions-${budget.id}`}
                  aria-label={`Buttons for ${getBudgetCategoryLabel(budget)}`}
                  className="-mr-2 inline-flex h-9 w-8 !min-h-0 !min-w-0 touch-target-small items-center justify-center rounded-md text-gray-500 dark:text-gray-400"
                >
                  <MoreDots />
                </button>
              )}
              <div
                id={`${controlsId}-actions-${budget.id}`}
                className={`${buttonsBehindDots && budgetWithActions !== budget.id ? 'hidden' : 'flex'} w-full items-center justify-end gap-3 lg:w-auto`}
              >
                <button
                  onClick={() => void handleToggleActive(budget.id, budget.isActive)}
                  /* Two neutral grounds one step apart, the pair the C/R chips
                     already use — not a hue against a grey. Active is the
                     resting default of every budget on this page and a mark
                     worn by nearly all of them marks nothing; the word in the
                     chip is what says which state it is, and the ground only
                     has to stop the two reading as one control (stock-blue
                     ruling, 28 Aug §4). */
                  className={`px-3 py-1 text-body rounded ${
                    budget.isActive !== false
                      ? 'bg-[#e2e6ed] text-[#475569] dark:bg-gray-600 dark:text-gray-100'
                      : 'bg-gray-100 dark:bg-gray-700 text-gray-700 dark:text-gray-300'
                  }`}
                >
                  {budget.isActive !== false ? 'Active' : 'Inactive'}
                </button>
                <IconButton
                  onClick={() => handleEdit(budget)}
                  icon={<EditIcon size={20} />}
                  variant="ghost"
                  size="md"
                  className="text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-200 min-w-[44px] min-h-[44px]"
                  title="Edit Budget"
                />
                <IconButton
                  onClick={() => void handleDelete(budget)}
                  icon={<DeleteIcon size={20} />}
                  variant="ghost"
                  size="md"
                  className="text-red-500 hover:text-red-700 dark:text-red-400 dark:hover:text-red-300 min-w-[44px] min-h-[44px]"
                  title="Delete Budget"
                />
              </div>
            </div>

            <div className="space-y-1.5 sm:space-y-3">
              {/* A budget whose first day is still to come has no spend to
                  draw and no percentage to claim: "0% used" would read as a
                  budget nobody has touched, when it is one that has not begun.
                  It says when it starts, and what it will allow. */}
              {budget.window.notStarted ? (
                <p className="text-body text-gray-700 dark:text-gray-200">
                  {budget.pace.text} · {formatCurrency(budget.effectiveAmount)} for the{' '}
                  {budget.periodLabel.toLowerCase() === 'yearly' ? 'year' : 'period'}
                </p>
              ) : (
              <>
              {/* THE FIGURE IS THE BUTTON. "Spent £655 of £500" is a claim,
                  and the click asks for its evidence: the transactions it was
                  summed from, for the days the caption names. Spans inside,
                  because a button holds phrasing content only; the negative
                  margin lets the hover ground reach past the text without
                  moving it. */}
              <button
                type="button"
                onClick={() => openBudgetDrill(getBudgetCategoryLabel(budget), budget.shown)}
                className="flex w-[calc(100%+1rem)] -mx-2 px-2 py-1 justify-between text-body text-left rounded-lg hover:bg-gray-50 dark:hover:bg-gray-700/50 transition-colors"
                aria-label={`${getBudgetCategoryLabel(budget)}: spent ${formatCurrency(budget.shown.spent)} of ${formatCurrency(budget.shown.allowance)}. Show the transactions`}
                title="Show the transactions behind this figure"
                data-testid="budget-spent-drill"
              >
                <span className="text-gray-600 dark:text-gray-400">Spent</span>
                <span className="font-medium text-gray-900 dark:text-white">
                  {formatCurrency(budget.shown.spent)} of {formatCurrency(budget.shown.allowance)}
                </span>
              </button>

              {/* THE CARRY, NAMED (owner, 7 Nov 2026). An allowance that is
                  not the plan has to say why, and from where: the cycle
                  before, under the budget's own mode. A figure, not a verdict
                  — neutral ink, signed by formatCurrency, and absent when
                  nothing was carried (a zero earns no line). */}
              {!budget.carriedIn.isZero() && budget.carriedFrom && (
                <p className="text-dense text-gray-500 dark:text-gray-400" data-testid="budget-carry">
                  Includes <span className={negativeTone(budget.carriedIn.toNumber(), '')}>{formatCurrency(budget.carriedIn)}</span> carried over from {describeBudgetWindow(budget.carriedFrom)}
                </p>
              )}
              {/* WHAT OTHERS SENT (owner, 7 Nov 2026: where a surplus goes).
                  Named by sender, so the figure can be traced to the budget
                  whose period left it. A figure, not a verdict. */}
              {!budget.receivedIn.isZero() && (
                <p className="text-dense text-gray-500 dark:text-gray-400" data-testid="budget-received">
                  Includes {formatCurrency(budget.receivedIn)} sent here from{' '}
                  {budget.receivedFrom.map(entry => budgetLabelById.get(entry.budgetId) ?? 'another budget').join(', ')}
                </p>
              )}
              {budget.rolloverTo !== null && (
                <p className="text-dense text-gray-500 dark:text-gray-400" data-testid="budget-sends">
                  What is left at the end of the period goes to {budgetLabelById.get(budget.rolloverTo) ?? 'another budget'}
                </p>
              )}

              {/* The BAR stops at full — there is no more room to draw — while
                  the figures below it keep telling the truth past 100%. */}
              <div
                className="w-full bg-gray-200 dark:bg-gray-700 rounded-full h-2"
                role="progressbar"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={Math.round(Math.min(budget.shown.percentage, 100))}
                aria-valuetext={`${formatPercentage(budget.shown.percentage, 0)}% of ${getBudgetCategoryLabel(budget)} budget used`}
              >
                <div
                  className={`h-2 rounded-full transition-all ${getProgressColor(budget.shown.percentage)}`}
                  style={{ width: `${Math.min(budget.shown.percentage, 100)}%` }}
                />
              </div>

              <div className="flex justify-between text-body">
                <span className="text-gray-600 dark:text-gray-400">
                  {`${formatPercentage(budget.shown.percentage, 0)}% used`}
                </span>
                <span className={`font-medium ${
                  budget.shown.remaining >= 0 ? 'text-green-600 dark:text-green-400' : 'text-red-600 dark:text-red-400'
                }`}>
                  {budget.shown.remaining >= 0
                    ? `${formatCurrency(budget.shown.remaining)} remaining`
                    : `over budget by ${formatCurrency(Math.abs(budget.shown.remaining))}`}
                </span>
              </div>

              {/* PACE: how much of the window has gone beside how much of the
                  money has. Red only when spending runs AHEAD of the time —
                  the one reading that needs attention; behind pace and on
                  pace are findings, not alarms (the colour rule). A budget of
                  nothing paces nothing, so it carries only the time gone. */}
              {/* UNDER A SHORTER READING the figures above already say
                  whether spending is ahead of the months begun, so a second
                  pace by days beside them would be two answers to one
                  question. The line says the whole period instead, so the
                  plan it was shared from is never off the card. */}
              {budget.shown.short ? (
              <p className="text-xs text-gray-500 dark:text-gray-400" data-testid="budget-whole-period">
                {formatCurrency(budget.spent)} of {formatCurrency(budget.effectiveAmount)} for the whole period
              </p>
              ) : (
              <div className="flex justify-between text-xs text-gray-500 dark:text-gray-400">
                <span>{budget.pace.text}</span>
                {/* PAID IN ONE GO (owner, 7 Nov 2026): a lump has no pace
                    to be behind — eleven months of "£x under the pace" on
                    an insurance budget said nothing true. It is unpaid or
                    paid, and neither needs colour; the figures above say
                    whether the payment fitted the allowance. */}
                {budget.paceShape === 'once' ? (
                  <span data-testid="budget-lump">{budget.spent > 0 ? 'paid' : `not yet paid${budget.lastPaid}`}</span>
                ) : budget.effectiveAmount.greaterThan(0) && (
                  <span className={budget.paceDifference.greaterThan(0) ? 'text-red-600 dark:text-red-400' : ''}>
                    {budget.paceDifference.abs().lessThan(1)
                      ? 'on pace'
                      : budget.paceDifference.greaterThan(0)
                        ? `${formatCurrency(budget.paceDifference)} over the pace`
                        : `${formatCurrency(budget.paceDifference.abs())} under the pace`}
                  </span>
                )}
              </div>
              )}
              </>
              )}

              {/* The basis, said where the figure is read. */}
              {budget.includesConverted && (
                <p className="text-dense text-gray-500 dark:text-gray-400" data-testid="budget-converted-note">
                  Includes spending in another currency, at each day&rsquo;s exchange rate.
                </p>
              )}

              {/* Only when there is no rate. Named by its consequence: the
                  spend shown is short of what was actually spent. */}
              {/* Neutral, permanent, no tint and no icon — the ruling on
                  caveats. "Spending on accounts in another currency is left
                  out" is a standing truth about what this figure can cover, the
                  same species as the uncategorised note on the Reports gallery.
                  Amber made it look like a transient problem with the data,
                  which is the opposite of what it is. */}
              {budget.excludedForeignCount > 0 && (
                <p className="text-dense text-gray-500 dark:text-gray-400">
                  Spending on accounts in another currency is left out, so you have spent more than this.
                </p>
              )}

              {/* PAST PERIODS (owner, 7 Nov 2026: "how this budget did in
                  each past cycle"). Offered only once there IS a past — a
                  budget in its first cycle has nothing to show and the
                  control would be furniture; `carriedFrom` is the one
                  evaluation's own answer to whether a cycle came before. */}
              {budget.carriedFrom && (
                <div>
                  <button
                    type="button"
                    onClick={() => toggleHistory(budget.id)}
                    aria-expanded={openHistories.has(budget.id)}
                    className="flex items-center gap-1 text-dense text-gray-700 dark:text-gray-200 min-h-[44px]"
                  >
                    {openHistories.has(budget.id)
                      ? <ChevronDownIcon size={14} className="text-gray-400 shrink-0" />
                      : <ChevronRightIcon size={14} className="text-gray-400 shrink-0" />}
                    Past periods
                  </button>
                  {openHistories.has(budget.id) && (
                    <BudgetCycleHistory budget={budget} evaluatedAt={evaluatedAt} />
                  )}
                </div>
              )}
            </div>
          </div>
        ))}
          </div>

          {/* The house empty-state pattern (Claude Design, 22 Aug §3): what is
              absent, what follows from it, and remedies as REAL CONTROLS —
              this was centred text with "Create your first budget" rendered as
              a plain link, predating batch 7. The second way in goes to the
              Forecast's twelve-month category P&L, which is precisely the
              reading a first budget wants (turning it INTO budgets stays an
              explicit act on that page, per the promotion rule). */}
          {budgetsUnread && !isLoading && (
            <div className="md:col-span-2">
              <EmptyState
                title="Your budgets couldn't be loaded"
                description="Nothing has been lost. Trying again reloads the app."
                action={{ label: 'Try again', onClick: () => window.location.reload() }}
              />
            </div>
          )}
          {budgets.length === 0 && !budgetsUnread && !isLoading && (
            <div className="md:col-span-2">
              <EmptyState
                title="No budgets yet"
                description="Budgets are what turn your categories into a plan — until there's one here, nothing on this page has anything to measure against."
                action={{ label: 'Create a budget', onClick: () => setIsModalOpen(true) }}
                secondaryAction={{
                  label: 'See last year’s spending',
                  onClick: () => navigate(preserveDemoParam('/forecast', location.search)),
                }}
              />
            </div>
          )}
        </div>
        </div>
      )}

      {/* The features that used to be tabs (§12): each a collapsed fold,
          content mounted only when opened — a heading is cheap, five hundred
          lines of hidden component are not. Earned by a budget existing,
          per the same rule as the summary trio. */}
      {featuresEarned && (
        <div className="mt-8 space-y-3">
          {/* Templates left this list on 1 Sep 2026 (owner: "DELETE THE
              TEMPLATES"): applying a budget set in one go is the wizard's
              job now, and the named-sets remainder lived in localStorage —
              sets that would not follow a person between devices. Rollover
              left on 7 Nov 2026: it was a screen that applied a carry by
              hand, month by month, for monthly budgets alone, and held its
              settings in localStorage; it is now a mode on each budget, in
              the editor, and the carry is derived (utils/budgetEvaluation). */}
          {([
            ['alerts', BellIcon, 'Spending alerts', 'Budgets close to their limit or past it, and which ones to stay quiet about.'],
          ] as const).map(([key, Icon, title, blurb]) => (
            <div key={key} className="bg-white dark:bg-gray-800 rounded-2xl shadow-lg border border-gray-100 dark:border-gray-700">
              <button
                type="button"
                onClick={() => toggleFeature(key)}
                aria-expanded={openFeatures.has(key)}
                className="w-full flex items-center gap-3 p-5 text-left"
              >
                <Icon size={18} className="text-gray-500 dark:text-gray-400 shrink-0" />
                <span className="flex-1 min-w-0">
                  <span className="block text-body font-semibold text-gray-900 dark:text-white">{title}</span>
                  <span className="block text-sm text-gray-500 dark:text-gray-400">{blurb}</span>
                </span>
                {openFeatures.has(key)
                  ? <ChevronDownIcon size={18} className="text-gray-400 shrink-0" />
                  : <ChevronRightIcon size={18} className="text-gray-400 shrink-0" />}
              </button>
              {openFeatures.has(key) && (
                <div className="px-5 pb-5">
                  <SpendingAlerts budgets={warnable} />
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {/* Mounted only once asked for: the wizard is a lazy chunk, and mounting
          it unconditionally would fetch it for every visit to this page. */}
      {isSetupOpen && !budgetsUnread && (
        <Suspense fallback={null}>
          <BudgetWizard isOpen onClose={() => setIsSetupOpen(false)} />
        </Suspense>
      )}

      {/* The rows behind a card's figure. Mounted only while open, as on the
          Dashboard: the modal reads live context and has no business doing so
          for a list nobody asked for. */}
      {budgetDrill && (
        <ReportDrillModal target={budgetDrill} onClose={() => setBudgetDrill(null)} categories={categories} />
      )}

      <BudgetModal
        isOpen={isModalOpen && !budgetsUnread}
        onClose={handleModalClose}
        budget={editingBudget || undefined}
        // One line per category (Money's model): when the chosen category
        // already has a budget, the modal offers to edit THAT one instead of
        // adding a second that would double-count.
        onEditExisting={setEditingBudget}
      />

      {/* id bumped from `budget-intro`: the old copy recommended envelope
          and zero-based budgeting, both retired in #393 — a tip pointing at
          deleted features is wrong, not stale, so past dismissers see the
          correction once. */}
      <PageTip
        id="budget-intro-2"
        title="Track your spending with budgets"
        description="Give a category a limit for its period — weekly, monthly or yearly — and the bar shows what you've spent against it. What a budget does with what each period leaves is set when you edit it; alerts are in the fold below the list."
      />
    </PageWrapper>
  );
}
