/* eslint-disable react-refresh/only-export-components */
import React, { createContext, useContext, useState, useCallback, useEffect, useRef } from 'react';
import type { ReactNode } from 'react';
import { notificationService } from '../services/notificationService';
import type { Transaction } from '../types';
import { useCurrencyDecimal } from '../hooks/useCurrencyDecimal';
import { logActivity } from '../hooks/useActivityTracking';
import { preferences } from '../services/preferencesService';

const NOTIFICATION_TYPES = ['info', 'success', 'warning', 'error'] as const;
export type NotificationType = (typeof NOTIFICATION_TYPES)[number];

const NOTIFICATION_CATEGORIES = ['transaction', 'account', 'budget'] as const;
/**
 * What the alert is ABOUT, as opposed to how loud it is (`NotificationType`).
 *
 * Only alerts that carry a category reach the notification bell — see the
 * bridge effect below. That is deliberate: "Report Saved" and the other
 * acknowledgements raised by the reports pages are momentary receipts, not
 * things a user should have to dismiss from a feed tomorrow morning.
 */
export type NotificationCategory = (typeof NOTIFICATION_CATEGORIES)[number];

/**
 * Where clicking the alert in the bell should take the user.
 *
 * These are the FALLBACKS — the destination for an alert that named no subject
 * of its own. An alert that knows its transaction carries a register deep link
 * as its `actionUrl` instead (see useActivityLogger), which is always the
 * better answer. With no subject, the honest landing for a transaction alert is
 * the list of accounts: the registers are what it would have pointed into, and
 * there is no global list of transactions to open any more.
 */
const CATEGORY_ROUTES: Record<NotificationCategory, string> = {
  transaction: '/accounts',
  account: '/accounts',
  budget: '/budget'
};

export interface Notification {
  id: string;
  type: NotificationType;
  title: string;
  message?: string;
  timestamp: Date;
  read: boolean;
  /**
   * Stable identity for "this same alert again".
   *
   * WHY: budget alerts are raised from a render effect, so the same alert is
   * offered every time the page recomputes. Without a key the only thing to
   * compare was the rendered message text — which the old dedupe checked
   * against a `budget-<id>-<pct>` string it never stored, so it never matched
   * once and every recompute appended another notification. A key that does
   * not change when the wording (or the exact percentage) does is what makes
   * repeat suppression actually work.
   *
   * Persisted with the notification, so a reload does not re-raise it either.
   */
  dedupeKey?: string;
  /** What this alert is about. Absent for transient acknowledgements. */
  category?: NotificationCategory;
  action?: {
    label: string;
    onClick: () => void;
  };
}

/** How long a dedupeKey suppresses a repeat of the same alert. */
const DEDUPE_WINDOW_MS = 24 * 60 * 60 * 1000;
/** Hard cap on stored notifications (spam guard). */
const MAX_NOTIFICATIONS = 50;
/** How many survive a reload, and how old the oldest may be. */
const MAX_RESTORED_NOTIFICATIONS = 20;
const MAX_RESTORED_AGE_MS = 7 * 24 * 60 * 60 * 1000;

const STORAGE_KEY = 'money_management_notifications';

/**
 * What a user who has never opened the alert settings gets.
 *
 * Stated once, here, because the old code stated it twice and disagreed with
 * itself: the initialiser did `saved === 'true'`, which turns "no stored
 * preference" into OFF, while the catch fallback returned `true`. So the
 * intended default only applied when localStorage threw. Reading a stored
 * preference and choosing a default when there ISN'T one are two different
 * questions, and `readStoredFlag` now asks them separately.
 */
const DEFAULT_BUDGET_ALERTS_ENABLED = true;
const DEFAULT_ALERT_THRESHOLD = 80;
const DEFAULT_LARGE_TRANSACTION_ALERTS_ENABLED = true;
const DEFAULT_LARGE_TRANSACTION_THRESHOLD = 500;

const BUDGET_ALERTS_ENABLED_KEY = 'money_management_budget_alerts_enabled';
const LARGE_TRANSACTION_ALERTS_ENABLED_KEY = 'money_management_large_transaction_alerts_enabled';

/** Proof that the one-time repair below has already been offered to this browser. */
const ALERT_PREFS_MIGRATION_KEY = 'wt_alert_prefs_migrated_v1';

/**
 * Undo the stored "false" that nobody chose — exactly once, ever.
 *
 * Correcting the default above only helps people who have never run the app.
 * The old build did not merely DEFAULT these two toggles to off: it read an
 * absent preference as `saved === 'true'` (i.e. false), and the persistence
 * effect beside it then WROTE that false straight back to localStorage on first
 * mount. So every browser that has ever opened Reckley is carrying an
 * explicit `"false"` for both alert toggles that its user never picked, and a
 * corrected default will never be consulted again.
 *
 * WHY A MARKER KEY: the stored value cannot tell the two cases apart. "The bug
 * wrote this" and "the user switched alerts off" both look exactly like
 * `"false"` — there is no third piece of evidence in the value itself. So the
 * decision is made on a different fact entirely: has this repair already run in
 * this browser? The marker records that, and nothing else. First run after this
 * ships, both flags go back to their intended defaults and the marker is
 * written; every run afterwards returns on the first line. A user who turns
 * alerts off tomorrow keeps that choice for good, because by then the marker is
 * there and this function no longer touches their preferences.
 *
 * Called from render, BEFORE the useState initialisers below read storage, so
 * the very first read already sees the corrected values and no wrong state is
 * ever shown. Safe to call repeatedly — the marker in storage, not a
 * module-level flag, is what makes it once-only, which also means it behaves
 * identically on a fresh page load and on a StrictMode double-render.
 */
function migrateAlertPreferencesOnce(): void {
  try {
    if (localStorage.getItem(ALERT_PREFS_MIGRATION_KEY) !== null) return;
    preferences.setItem(BUDGET_ALERTS_ENABLED_KEY, String(DEFAULT_BUDGET_ALERTS_ENABLED));
    preferences.setItem(
      LARGE_TRANSACTION_ALERTS_ENABLED_KEY,
      String(DEFAULT_LARGE_TRANSACTION_ALERTS_ENABLED)
    );
    localStorage.setItem(ALERT_PREFS_MIGRATION_KEY, 'true');
  } catch {
    // A browser that refuses localStorage has no wrongly-stored `false` to
    // repair either — readStoredFlag falls back to the same defaults.
  }
}

/**
 * A stored on/off preference, or `fallback` when none has been saved.
 *
 * The four alert preferences below read and write the PREFERENCES DOCUMENT,
 * which travels with the account: "warn me when a transaction is over £500" is
 * a statement about the user's money, and having to say it again on every
 * machine is exactly the reset the restore exposed. The one-time repair marker
 * above stays in localStorage — it records a fix applied to THIS browser's
 * wrongly-stored `false`, and re-applying it elsewhere would overwrite a real
 * choice with a default.
 */
function readStoredFlag(key: string, fallback: boolean): boolean {
  try {
    const saved = preferences.getItem(key);
    if (saved === null) return fallback;
    return saved === 'true';
  } catch {
    return fallback;
  }
}

/** A stored numeric preference, or `fallback` when none has been saved. */
function readStoredNumber(key: string, fallback: number): number {
  try {
    const saved = preferences.getItem(key);
    if (saved === null) return fallback;
    const parsed = parseInt(saved, 10);
    return Number.isFinite(parsed) ? parsed : fallback;
  } catch {
    return fallback;
  }
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null;

const isNotificationType = (value: unknown): value is NotificationType =>
  typeof value === 'string' && NOTIFICATION_TYPES.some((type): boolean => type === value);

const isNotificationCategory = (value: unknown): value is NotificationCategory =>
  typeof value === 'string' && NOTIFICATION_CATEGORIES.some((category): boolean => category === value);

/**
 * A notification's timestamp as an instant. Declared a Date, but a restored
 * one arrives as the ISO string JSON wrote — and `string > Date` is always
 * false, which is exactly how the old 24-hour dedupe window silently matched
 * nothing. NaN for anything unreadable, so it falls outside every window.
 */
const timestampMs = (notification: Notification): number => {
  const raw: unknown = notification.timestamp;
  if (raw instanceof Date) return raw.getTime();
  if (typeof raw === 'string' || typeof raw === 'number') return new Date(raw).getTime();
  return Number.NaN;
};

/**
 * A stored notification back into a real one, or null when the record is not
 * usable. `action.onClick` is a function and cannot survive JSON, so a
 * restored action is dropped rather than rendered as a button that throws when
 * clicked.
 */
function reviveNotification(value: unknown): Notification | null {
  if (!isRecord(value)) return null;
  const { id, type, title, message, timestamp, read, dedupeKey, category } = value;
  if (typeof id !== 'string' || id === '') return null;
  if (!isNotificationType(type)) return null;
  if (typeof title !== 'string') return null;

  const time = typeof timestamp === 'string' || typeof timestamp === 'number'
    ? new Date(timestamp)
    : timestamp instanceof Date ? timestamp : null;
  if (time === null || !Number.isFinite(time.getTime())) return null;

  return {
    id,
    type,
    title,
    ...(typeof message === 'string' ? { message } : {}),
    timestamp: time,
    read: read === true,
    ...(typeof dedupeKey === 'string' ? { dedupeKey } : {}),
    ...(isNotificationCategory(category) ? { category } : {})
  };
}

/**
 * Label a batch from notificationService with what it is about.
 *
 * The service builds its alerts from generic rules and so cannot say whether
 * a given batch is budgets, transactions or goals — but the caller asking for
 * them always knows, which is why the label is applied here rather than
 * guessed from an id prefix later.
 */
function withCategory(notifications: Notification[], category: NotificationCategory): Notification[] {
  return notifications.map((notification): Notification => ({ ...notification, category }));
}

/**
 * ─ THE RAISED-KEY LEDGER ───────────────────────────────────────────────────
 *
 * Suppression used to BE the notification list: `hasRecentDuplicate` asked
 * whether a matching `dedupeKey` was currently on the board. That works right
 * up until somebody clears the board — at which point the memory of what had
 * been raised is thrown away with it, the next generator run finds nothing to
 * dedupe against, and every alert the user has just dismissed comes straight
 * back. Reported as: "I clear them all and then some old ones pop back up
 * later on when new ones get added."
 *
 * Dismissing is a STRONGER signal than having seen it, not a weaker one, so
 * the fix is not merely to remember across a clear: dismissing an alert
 * restarts its window. If the underlying condition is still true tomorrow it
 * may speak again — that is the design, one warning per budget per day — but
 * it does not get to speak again this afternoon because the list was tidied.
 *
 * Kept apart from the notifications themselves, and persisted separately, so
 * that clearing one cannot clear the other. Pruned on every write; a key older
 * than the window can never suppress anything again.
 */
const DEDUPE_LEDGER_KEY = 'money_management_notification_dedupe';

type DedupeLedger = Record<string, number>;

function readDedupeLedger(): DedupeLedger {
  try {
    const raw = localStorage.getItem(DEDUPE_LEDGER_KEY);
    if (raw === null) return {};
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return {};
    const out: DedupeLedger = {};
    for (const [key, value] of Object.entries(parsed)) {
      if (typeof value === 'number' && Number.isFinite(value)) out[key] = value;
    }
    return out;
  } catch {
    // A corrupt ledger must not stop notifications working. The cost of
    // starting empty is one repeated alert; the cost of throwing is the bell.
    return {};
  }
}

function writeDedupeLedger(ledger: DedupeLedger, nowMs: number): DedupeLedger {
  const oldest = nowMs - DEDUPE_WINDOW_MS;
  const pruned: DedupeLedger = {};
  for (const [key, at] of Object.entries(ledger)) {
    if (at >= oldest) pruned[key] = at;
  }
  try {
    localStorage.setItem(DEDUPE_LEDGER_KEY, JSON.stringify(pruned));
  } catch {
    // Storage full or unavailable — in-memory suppression still holds for
    // this session, which is the case the owner reported.
  }
  return pruned;
}

/** Stamp these keys as raised (or dismissed) now, restarting their windows. */
function recordDedupeKeys(keys: readonly string[], nowMs: number): void {
  if (keys.length === 0) return;
  const ledger = readDedupeLedger();
  for (const key of keys) ledger[key] = nowMs;
  writeDedupeLedger(ledger, nowMs);
}

/**
 * Has this exact alert already been raised inside the dedupe window?
 *
 * Asks the LEDGER as well as the board, and the ledger is the half that
 * survives a clear.
 */
function hasRecentDuplicate(existing: Notification[], dedupeKey: string, nowMs: number): boolean {
  const oldest = nowMs - DEDUPE_WINDOW_MS;
  if (existing.some((n): boolean => n.dedupeKey === dedupeKey && timestampMs(n) >= oldest)) {
    return true;
  }
  const raisedAt = readDedupeLedger()[dedupeKey];
  return raisedAt !== undefined && raisedAt >= oldest;
}

/**
 * Collision-free ids. `notification-${Date.now()}` collided whenever two
 * notifications were raised inside the same millisecond — which is precisely
 * what a loop of budget alerts does — and duplicate keys break markAsRead and
 * removeNotification (they act on every colliding row).
 */
function createNotificationId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `notification-${crypto.randomUUID()}`;
  }
  return `notification-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

export interface BudgetAlert {
  budgetId: string;
  categoryName: string;
  percentage: number;
  spent: number;
  budget: number;
  period: string;
  /** Spending in another currency was left out, so the true figure is higher. */
  excludesForeign?: boolean;
  type: 'warning' | 'danger';
}

interface NotificationContextType {
  notifications: Notification[];
  unreadCount: number;
  budgetAlertsEnabled: boolean;
  setBudgetAlertsEnabled: (enabled: boolean) => void;
  alertThreshold: number;
  setAlertThreshold: (threshold: number) => void;
  largeTransactionAlertsEnabled: boolean;
  setLargeTransactionAlertsEnabled: (enabled: boolean) => void;
  largeTransactionThreshold: number;
  setLargeTransactionThreshold: (threshold: number) => void;
  addNotification: (notification: Omit<Notification, 'id' | 'timestamp' | 'read'>) => void;
  addNotifications: (notifications: Notification[]) => void;
  markAsRead: (id: string) => void;
  markAllAsRead: () => void;
  removeNotification: (id: string) => void;
  clearAll: () => void;
  checkBudgetAlerts: (budgetAlerts: BudgetAlert[]) => void;
  checkLargeTransaction: (amount: number, description: string) => void;
  checkEnhancedTransactionAlerts: (transaction: Transaction, allTransactions: Transaction[]) => void;
}

const NotificationContext = createContext<NotificationContextType | undefined>(undefined);

export function NotificationProvider({ children }: { children: ReactNode }): React.JSX.Element {
  // Deliberately above the first useState: the initialisers read localStorage,
  // and the repair has to have happened by then or the user sees one render of
  // the state the old bug left behind.
  migrateAlertPreferencesOnce();

  const [notifications, setNotifications] = useState<Notification[]>((): Notification[] => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (!saved) return [];
      const parsed: unknown = JSON.parse(saved);
      if (!Array.isArray(parsed)) return [];

      // Keep the 20 most recent, and nothing older than a week. Every entry is
      // revived (not trusted): JSON gives back plain values, so `timestamp`
      // becomes a real Date here rather than a string masquerading as one.
      const oldestAllowed = Date.now() - MAX_RESTORED_AGE_MS;
      const restored: Notification[] = [];
      for (const entry of parsed) {
        const notification = reviveNotification(entry);
        if (notification === null) continue;
        if (notification.timestamp.getTime() <= oldestAllowed) continue;
        restored.push(notification);
        if (restored.length === MAX_RESTORED_NOTIFICATIONS) break;
      }
      return restored;
    } catch {
      return [];
    }
  });

  const [budgetAlertsEnabled, setBudgetAlertsEnabled] = useState((): boolean =>
    readStoredFlag(BUDGET_ALERTS_ENABLED_KEY, DEFAULT_BUDGET_ALERTS_ENABLED)
  );

  const [alertThreshold, setAlertThreshold] = useState((): number =>
    readStoredNumber('money_management_alert_threshold', DEFAULT_ALERT_THRESHOLD)
  );

  const [largeTransactionAlertsEnabled, setLargeTransactionAlertsEnabled] = useState((): boolean =>
    readStoredFlag(
      LARGE_TRANSACTION_ALERTS_ENABLED_KEY,
      DEFAULT_LARGE_TRANSACTION_ALERTS_ENABLED
    )
  );

  const [largeTransactionThreshold, setLargeTransactionThreshold] = useState((): number =>
    readStoredNumber('money_management_large_transaction_threshold', DEFAULT_LARGE_TRANSACTION_THRESHOLD)
  );
  const { formatCurrency } = useCurrencyDecimal();

  const unreadCount = notifications.filter((n): boolean => !n.read).length;

  useEffect((): void => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(notifications));
  }, [notifications]);

  /**
   * The bridge from the alerts computed here to the notification bell the app
   * actually mounts.
   *
   * These alerts were correct, deduped and persisted into state that nothing
   * rendered: the two components written to display them have no importers,
   * while the header's bell reads the separate activity feed. Rather than swap
   * the header over — which would trade one invisible feed for another and
   * lose the activity entries users see today — accepted alerts are announced
   * into that same feed.
   *
   * WHY from an effect rather than from inside addNotification: whether an
   * alert is accepted is decided inside a `setNotifications` updater, and
   * React re-runs updaters under StrictMode (which this app enables). Firing a
   * browser event from there would post every alert to the feed twice in
   * development. Watching the committed list instead asks the only question
   * that matters — what actually landed — exactly once per alert, and covers
   * addNotification and addNotifications with one piece of code.
   *
   * The first run only takes a census: alerts restored from a previous session
   * are already old news and must not re-announce themselves on every reload.
   */
  const bridgedNotificationIds = useRef<Set<string> | null>(null);
  useEffect((): void => {
    if (bridgedNotificationIds.current === null) {
      bridgedNotificationIds.current = new Set(notifications.map((n): string => n.id));
      return;
    }

    for (const notification of notifications) {
      if (bridgedNotificationIds.current.has(notification.id)) continue;
      bridgedNotificationIds.current.add(notification.id);
      if (notification.category === undefined) continue;

      logActivity({
        type: notification.category,
        title: notification.title,
        description: notification.message ?? '',
        actionUrl: CATEGORY_ROUTES[notification.category]
        // Deliberately no `amount`: the bell renders a bare amount green when
        // positive and red when negative, which would paint a large EXPENSE
        // green (the threshold check passes it a magnitude). The figure is
        // already in the message, formatted the way the rest of the app
        // writes money.
      });
    }
  }, [notifications]);

  useEffect((): void => {
    preferences.setItem(BUDGET_ALERTS_ENABLED_KEY, budgetAlertsEnabled.toString());
  }, [budgetAlertsEnabled]);

  useEffect((): void => {
    preferences.setItem('money_management_alert_threshold', alertThreshold.toString());
  }, [alertThreshold]);

  useEffect((): void => {
    preferences.setItem(LARGE_TRANSACTION_ALERTS_ENABLED_KEY, largeTransactionAlertsEnabled.toString());
  }, [largeTransactionAlertsEnabled]);

  useEffect((): void => {
    preferences.setItem('money_management_large_transaction_threshold', largeTransactionThreshold.toString());
  }, [largeTransactionThreshold]);

  // What is on the board now, for deciding whether a notice is a repeat. Kept
  // up to date by hand between renders, so two in one tick see each other.
  const board = useRef(notifications);
  board.current = notifications;

  const addNotification = useCallback((notification: Omit<Notification, 'id' | 'timestamp' | 'read'>): void => {
    const newNotification: Notification = {
      ...notification,
      id: createNotificationId(),
      timestamp: new Date(),
      read: false
    };

    // Decided and stamped HERE, not inside the state updater: React may run an
    // updater twice, and the second run used to find the first one's stamp and
    // drop the notice. A repeat sets no state at all, so a caller firing this
    // from a render effect cannot re-trigger itself.
    if (
      newNotification.dedupeKey !== undefined &&
      hasRecentDuplicate(board.current, newNotification.dedupeKey, newNotification.timestamp.getTime())
    ) {
      return;
    }
    // Stamped on ACCEPT, so the suppression outlives both the notification
    // and any clear that removes it.
    if (newNotification.dedupeKey !== undefined) {
      recordDedupeKeys([newNotification.dedupeKey], newNotification.timestamp.getTime());
    }
    board.current = [newNotification, ...board.current];
    setNotifications((prev): Notification[] => [newNotification, ...prev].slice(0, MAX_NOTIFICATIONS));
  }, []);

  const addNotifications = useCallback((newNotifications: Notification[]): void => {
    const nowMs = Date.now();
    const knownIds = new Set(board.current.map((n): string => n.id));
    const accepted: Notification[] = [];

    for (const notification of newNotifications) {
      if (knownIds.has(notification.id)) continue;
      if (notification.dedupeKey !== undefined && (
        hasRecentDuplicate(board.current, notification.dedupeKey, nowMs) ||
        accepted.some((n): boolean => n.dedupeKey === notification.dedupeKey)
      )) continue;
      knownIds.add(notification.id);
      accepted.push(notification);
    }

    if (accepted.length === 0) return;
    recordDedupeKeys(
      accepted
        .map((n): string | undefined => n.dedupeKey)
        .filter((key): key is string => key !== undefined),
      nowMs
    );
    board.current = [...accepted, ...board.current];
    setNotifications((prev): Notification[] => [...accepted, ...prev].slice(0, MAX_NOTIFICATIONS));
  }, []);

  const markAsRead = useCallback((id: string): void => {
    setNotifications((prev): Notification[] => 
      prev.map((n): Notification => n.id === id ? { ...n, read: true } : n)
    );
  }, []);

  const markAllAsRead = useCallback((): void => {
    setNotifications((prev): Notification[] => 
      prev.map((n): Notification => ({ ...n, read: true }))
    );
  }, []);

  const removeNotification = useCallback((id: string): void => {
    setNotifications((prev): Notification[] => {
      const going = prev.find((n): boolean => n.id === id);
      // Dismissing is a stronger "I have dealt with this" than merely having
      // seen it, so the window restarts from now rather than from when the
      // alert was raised.
      if (going?.dedupeKey !== undefined) recordDedupeKeys([going.dedupeKey], Date.now());
      return prev.filter((n): boolean => n.id !== id);
    });
  }, []);

  const clearAll = useCallback((): void => {
    setNotifications((prev): Notification[] => {
      // THE BUG THIS FIXES. `setNotifications([])` on its own threw away the
      // only record that these had ever been raised, so the next generator
      // run put them straight back.
      recordDedupeKeys(
        prev
          .map((n): string | undefined => n.dedupeKey)
          .filter((key): key is string => key !== undefined),
        Date.now()
      );
      return [];
    });
  }, []);

  /**
   * Raise the budget alerts the Budget page has just computed.
   *
   * Identity matters here as much as behaviour: the page calls this from an
   * effect whose dependencies include this very callback, so closing over
   * `notifications` (as the old duplicate check did) re-created it on every
   * notification change and re-fired the effect — which added another
   * notification, which changed it again. Suppression now happens inside the
   * state updater against a stored key, leaving this callback stable.
   */
  const checkBudgetAlerts = useCallback((budgetAlerts: BudgetAlert[]): void => {
    if (!budgetAlertsEnabled) return;

    budgetAlerts.forEach((alert): void => {
      const type = alert.type === 'danger' ? 'error' : 'warning';
      const title = alert.type === 'danger'
        ? `Budget Exceeded: ${alert.categoryName}`
        : `Budget Warning: ${alert.categoryName}`;

      const message = alert.type === 'danger'
        ? `You've spent ${alert.percentage}% of your ${alert.period} budget (${formatCurrency(alert.spent)} of ${formatCurrency(alert.budget)})`
        : `You've spent ${alert.percentage}% of your ${alert.period} budget. Consider slowing down spending in this category.`;
      // An exclusion the reader is not told about is one they cannot allow for.
      const leftOut = alert.excludesForeign
        ? ' Spending on accounts in another currency is left out, so you have spent more than this.'
        : '';

      addNotification({
        type,
        title,
        message: `${message}${leftOut}`,
        category: 'budget',
        // The budget and the BAND it has crossed — deliberately not the exact
        // percentage, which moves with every new transaction and would raise a
        // fresh "84%… 85%… 86%" alert all day. One warning and at most one
        // exceeded notice per budget per day, which is what Money does.
        dedupeKey: `budget-${alert.budgetId}-${alert.type}`,
        action: {
          label: 'View Budget',
          onClick: (): void => {
            window.location.href = '/budget';
          }
        }
      });
    });
  }, [budgetAlertsEnabled, addNotification, formatCurrency]);

  const checkLargeTransaction = useCallback((amount: number, description: string): void => {
    if (!largeTransactionAlertsEnabled) return;
    
    if (amount >= largeTransactionThreshold) {
      addNotification({
        type: 'warning',
        title: 'Large Transaction Detected',
        message: `A large transaction of ${formatCurrency(amount)} was added: ${description}`,
        category: 'transaction',
        action: {
          // The alert is raised from an amount and a description, with no id
          // to point at, so it offers the accounts — where the registers are.
          label: 'View accounts',
          onClick: (): void => {
            window.location.href = '/accounts';
          }
        }
      });
    }
  }, [largeTransactionAlertsEnabled, largeTransactionThreshold, addNotification, formatCurrency]);

  const checkEnhancedTransactionAlerts = useCallback((transaction: Transaction, allTransactions: Transaction[]): void => {
    if (!largeTransactionAlertsEnabled) return;
    
    const newNotifications = notificationService.checkTransactionAlerts(transaction, allTransactions);
    if (newNotifications.length > 0) {
      addNotifications(withCategory(newNotifications, 'transaction'));
    }
  }, [largeTransactionAlertsEnabled, addNotifications]);

  return (
    <NotificationContext.Provider value={{
      notifications,
      unreadCount,
      budgetAlertsEnabled,
      setBudgetAlertsEnabled,
      alertThreshold,
      setAlertThreshold,
      largeTransactionAlertsEnabled,
      setLargeTransactionAlertsEnabled,
      largeTransactionThreshold,
      setLargeTransactionThreshold,
      addNotification,
      addNotifications,
      markAsRead,
      markAllAsRead,
      removeNotification,
      clearAll,
      checkBudgetAlerts,
      checkLargeTransaction,
      checkEnhancedTransactionAlerts,
    }}>
      {children}
    </NotificationContext.Provider>
  );
}

export function useNotifications(): NotificationContextType {
  const context = useContext(NotificationContext);
  if (!context) {
    throw new Error('useNotifications must be used within a NotificationProvider');
  }
  return context;
}
