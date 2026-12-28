import React from 'react';
import { useActivityTracking, type ActivityItem } from '../hooks/useActivityTracking';

/**
 * Activity badges — and the one decision they all share.
 *
 * Every badge in this file used to be `bg-red-500`, with `NavigationBadge`
 * alone on `bg-blue-500`. That is expense red spent on a COUNT, and it is the
 * inversion already corrected twice: on the reconciliation list, where four
 * amber chips competed with the one amber that means "your next move", and on
 * the Accounts page, where the same ruling landed on the UNRECONCILED figure
 * (DESIGN_RULINGS_2026-08-12, ruling A).
 *
 * The ruling generalises, and this file is where it generalises TO — five
 * badges, all of them wearing a signal they had not earned. Four were never
 * drawn anywhere and are gone (28 Dec 2026):
 *
 *   colour marks what needs attention. A count is not a next action.
 *
 * ── WHAT THE CALLER ACTUALLY MEANS ──────────────────────────────────────────
 *
 * Worth checking rather than assuming, because it decides the default. There
 * is exactly one call site in the app: `layout/NavComponents.tsx` renders
 * `NavigationBadge` on the sidebar's Accounts and Budget links, and every badge
 * here is fed by the same source — `useActivityTracking().getUnreadCount()`,
 * which counts rows the person has not looked at yet. Nothing in that is
 * wrong, overdue, failing or owed. It is "there are six things in here you
 * have not seen", which is the definition of a count.
 *
 * So neutral is the DEFAULT rather than an option, and red is the thing a
 * caller has to ask for. `tone="warning"` is there for a genuine warning — a
 * figure whose meaning is that something needs fixing — and today nothing
 * passes it. That is the correct state of affairs: the opt-in exists so that
 * the next person with a real warning does not have to re-argue this, not
 * because anything currently qualifies.
 *
 * The neutral palette is not invented here — it is the shipped chip from
 * `reconciliation/ReconciliationAccountList.tsx`, which is the de-amber pass's
 * own output, so a badge and a chip agree. (`#f1f3f7` / `#475569` from the
 * ruling, as the tokens that already hold those values.) No `tabular-nums`:
 * `index.css` makes tabular figures the app-wide default precisely so 96 call
 * sites stopped asking for it one class at a time.
 */

/**
 * What a badge's colour is claiming.
 *
 * `warning` is deliberately the long word to type. Reaching for it should feel
 * like a decision, because it is one — it spends the colour the app reserves
 * for what a number MEANS.
 */
export type BadgeTone = 'neutral' | 'warning';

/** Background + ink for a badge that carries a figure. */
const TONE_FILL: Record<BadgeTone, string> = {
  neutral: 'bg-surface-tertiary text-slate-600 dark:bg-gray-700 dark:text-gray-300',
  warning: 'bg-danger text-white'
};

/**
 * Inline badge for navigation items — the one badge the app actually renders.
 *
 * Was `bg-blue-500`, which is the "and some of them are blue" half of the
 * finding. Blue means nothing in this product, so it was neither a warning nor
 * neutral; it was a third thing that had to be learned.
 */
export function NavigationBadge({
  type,
  className = '',
  tone = 'neutral'
}: {
  type?: ActivityItem['type'];
  className?: string;
  tone?: BadgeTone;
}): React.JSX.Element | null {
  const { getUnreadCount } = useActivityTracking();
  const count = getUnreadCount(type);

  if (count === 0) return null;

  return (
    <span className={`ml-auto inline-flex items-center justify-center min-w-[20px] h-5 px-1.5 text-xs font-medium ${TONE_FILL[tone]} rounded-full ${className}`}>
      {count > 9 ? '9+' : count}
    </span>
  );
}
