import { useCallback, useEffect, useMemo, useSyncExternalStore } from 'react';
// WHOSE SESSION THIS IS, through a specifier that names no edition. This line
// used to be `useUser` from Clerk, which put a sign-in provider behind the count
// on a nav badge — the last cloud root a walk from `components/Layout` could
// find. The question this hook actually asks is "what do I file these under",
// and both editions have an answer to that. See `editions/identity.ts`.
import { useIdentityKey } from '@identity';

/**
 * The keys these notifications used to live under — ONE flat localStorage
 * entry for whoever happened to use this browser. Signing in as a different
 * user showed the previous user's alerts: real account names, real balance
 * movements. Found live 2026-07-26, one user's "balance updated" account activity
 * visible inside another user's session on the same phone.
 *
 * Purged on sight rather than migrated: an unscoped entry cannot prove whose
 * it is, and for financial alerts the only safe answer to "whose data is
 * this?" being unanswerable is deletion.
 */
const LEGACY_KEYS = ['recentActivities', 'lastActivityCheck'] as const;

const ACTIVITY_TYPES = ['transaction', 'account', 'budget'] as const;

export interface ActivityItem {
  id: string;
  type: (typeof ACTIVITY_TYPES)[number];
  title: string;
  description: string;
  timestamp: Date;
  read: boolean;
  actionUrl?: string;
  amount?: number;
  /** What `amount` is in. Absent means the currency the app is shown in. */
  currency?: string;
}

export type NewActivity = Omit<ActivityItem, 'id' | 'timestamp' | 'read'>;

interface ActivityCounts {
  total: number;
  unread: number;
  transactions: number;
  accounts: number;
  budgets: number;
}

const MOST_KEPT = 100;

/**
 * ONE LIST, however many places draw it.
 *
 * The bell is mounted twice and each nav badge counts for itself. Each used to
 * hold a list of its own and save it over the others', so a notice read in one
 * came back unread with the next one that arrived (28 Dec 2026).
 *
 * Filed under whoever this session belongs to, so alerts can never survive onto
 * someone else's session on a shared device. No owner (public pages, demo mode,
 * a window with no ledger open) means nothing is saved: the list still works,
 * in memory only.
 */
let owner: string | null | undefined;
let activities: readonly ActivityItem[] = [];
const listeners = new Set<() => void>();

const keyOf = (whose: string): string => `recentActivities:${whose}`;

const isActivity = (entry: unknown): entry is Omit<ActivityItem, 'timestamp'> & { timestamp: string } => {
  if (typeof entry !== 'object' || entry === null) return false;
  const row = entry as Partial<Record<keyof ActivityItem, unknown>>;
  return typeof row.id === 'string'
    && typeof row.title === 'string'
    && typeof row.timestamp === 'string'
    && !Number.isNaN(Date.parse(row.timestamp))
    // Older builds saved kinds nothing ever drew, and they took up the room.
    && ACTIVITY_TYPES.some((type) => type === row.type);
};

function read(whose: string): readonly ActivityItem[] {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(keyOf(whose)) ?? '[]');
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(isActivity).map((entry) => ({ ...entry, timestamp: new Date(entry.timestamp) }));
  } catch {
    // An unreadable list is an empty one; it must not stop the app opening.
    return [];
  }
}

function show(next: readonly ActivityItem[]): void {
  activities = next;
  for (const listener of listeners) listener();
}

function change(next: readonly ActivityItem[]): void {
  if (owner) {
    try {
      if (next.length === 0) localStorage.removeItem(keyOf(owner));
      else localStorage.setItem(keyOf(owner), JSON.stringify(next));
    } catch {
      // Storage full or refused: the list still holds for this session.
    }
  }
  show(next);
}

/** Opens this person's list. Asking again for the same person does nothing. */
export function openActivityFeed(whose: string | null): void {
  if (whose === owner) return;
  owner = whose;
  // The unscoped entries can belong to anyone who ever used this browser.
  for (const legacy of LEGACY_KEYS) localStorage.removeItem(legacy);
  show(whose === null ? [] : read(whose));
}

/** Puts a notice on the bell, from anywhere in the app. */
export function logActivity(activity: NewActivity): void {
  change([
    { ...activity, id: `activity_${crypto.randomUUID()}`, timestamp: new Date(), read: false },
    ...activities
  ].slice(0, MOST_KEPT));
}

/** Another tab changed the list. */
function followOtherTabs(event: StorageEvent): void {
  if (owner && event.key === keyOf(owner)) show(read(owner));
}

function subscribe(listener: () => void): () => void {
  if (listeners.size === 0) window.addEventListener('storage', followOtherTabs);
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) window.removeEventListener('storage', followOtherTabs);
  };
}

const snapshot = (): readonly ActivityItem[] => activities;

const markAsRead = (id: string): void =>
  change(activities.map((entry) => (entry.id === id ? { ...entry, read: true } : entry)));
const markAllAsRead = (): void => change(activities.map((entry) => ({ ...entry, read: true })));
const clearActivities = (): void => change([]);

export function useActivityTracking(): {
  activities: readonly ActivityItem[];
  counts: ActivityCounts;
  markAsRead: (id: string) => void;
  markAllAsRead: () => void;
  clearActivities: () => void;
  getUnreadCount: (type?: ActivityItem['type']) => number;
} {
  const whose = useIdentityKey();
  useEffect(() => openActivityFeed(whose), [whose]);
  const list = useSyncExternalStore(subscribe, snapshot);

  const counts = useMemo((): ActivityCounts => {
    const of = (type: ActivityItem['type']): number => list.filter((entry) => entry.type === type).length;
    return {
      total: list.length,
      unread: list.filter((entry) => !entry.read).length,
      transactions: of('transaction'),
      accounts: of('account'),
      budgets: of('budget')
    };
  }, [list]);

  const getUnreadCount = useCallback(
    (type?: ActivityItem['type']): number =>
      list.filter((entry) => !entry.read && (type === undefined || entry.type === type)).length,
    [list]
  );

  return { activities: list, counts, markAsRead, markAllAsRead, clearActivities, getUnreadCount };
}
