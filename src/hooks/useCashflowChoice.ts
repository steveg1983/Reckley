import { useCallback, useState } from 'react';
import { preferences } from '../services/preferencesService';
import type { CashflowGroup, CashflowLine, CashKind, CashSide } from '../utils/cashflow';

/**
 * What the Cashflow report counts (owner, 1 Jan 2027: leave transfers out to
 * see "total cash income", keep them in to see "total cash spend").
 *
 * A KIND can be left out whole (every transfer out), and one account or
 * category can be answered on its own, which beats its kind. So "no transfers
 * out, but count the business loan" still leaves out an account first paid
 * next month. Each side keeps what is left out and what is counted anyway.
 * They are flat lists of ids so that a restored backup can rename them
 * (PREFERENCE_KEYS_HOLDING_IDS).
 */
const KEYS = {
  in: { skip: 'reportsCashflowSkipIn', keep: 'reportsCashflowKeepIn' },
  out: { skip: 'reportsCashflowSkipOut', keep: 'reportsCashflowKeepOut' },
} as const;

type Lists = Record<CashSide, { skip: ReadonlySet<string>; keep: ReadonlySet<string> }>;

const readList = (key: string): ReadonlySet<string> => {
  const stored = preferences.getItem(key);
  if (stored === null) return new Set();
  try {
    const parsed: unknown = JSON.parse(stored);
    return new Set(Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === 'string') : []);
  } catch {
    // Unreadable is the same as never chosen: everything counts.
    return new Set();
  }
};
const writeList = (key: string, ids: ReadonlySet<string>): void => {
  if (ids.size === 0) preferences.removeItem(key);
  else preferences.setItem(key, JSON.stringify([...ids]));
};

const NONE: Lists = { in: { skip: new Set(), keep: new Set() }, out: { skip: new Set(), keep: new Set() } };

export interface CashflowChoice {
  counts: (line: Pick<CashflowLine, 'side' | 'kind' | 'item'>) => boolean;
  /** Count, or leave out, everything of one kind: single answers under it go. */
  setKind: (side: CashSide, kind: CashKind, counted: boolean, groups: readonly CashflowGroup[]) => void;
  setItem: (line: Pick<CashflowLine, 'side' | 'kind' | 'item'>, counted: boolean) => void;
  countEverything: () => void;
}

export function useCashflowChoice(): CashflowChoice {
  const [lists, setLists] = useState<Lists>(() => ({
    in: { skip: readList(KEYS.in.skip), keep: readList(KEYS.in.keep) },
    out: { skip: readList(KEYS.out.skip), keep: readList(KEYS.out.keep) },
  }));

  const save = useCallback((next: Lists): void => {
    setLists(next);
    for (const side of ['in', 'out'] as const) {
      writeList(KEYS[side].skip, next[side].skip);
      writeList(KEYS[side].keep, next[side].keep);
    }
  }, []);

  const counts: CashflowChoice['counts'] = ({ side, kind, item }) =>
    lists[side].keep.has(item) || (!lists[side].skip.has(item) && !lists[side].skip.has(kind));

  const change = (side: CashSide, edit: (skip: Set<string>, keep: Set<string>) => void): void => {
    const skip = new Set(lists[side].skip);
    const keep = new Set(lists[side].keep);
    edit(skip, keep);
    save({ ...lists, [side]: { skip, keep } });
  };

  return {
    counts,
    setKind: (side, kind, counted, groups) => change(side, (skip, keep) => {
      for (const line of groups.flatMap(group => group.lines)) {
        if (line.side !== side || line.kind !== kind) continue;
        skip.delete(line.item);
        keep.delete(line.item);
      }
      if (counted) skip.delete(kind);
      else skip.add(kind);
    }),
    setItem: ({ side, kind, item }, counted) => change(side, (skip, keep) => {
      skip.delete(item);
      keep.delete(item);
      if (counted && skip.has(kind)) keep.add(item);
      if (!counted && !skip.has(kind)) skip.add(item);
    }),
    countEverything: () => save(NONE),
  };
}
