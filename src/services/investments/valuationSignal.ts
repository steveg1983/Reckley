import { useSyncExternalStore } from 'react';

/**
 * What every surface that values investments shares: when to read again, and
 * whether the last read failed. Apart from the hook that does the reading, so
 * the notice at the top of the page can ask without carrying the valuation.
 */
type Listener = () => void;
const listeners = new Set<Listener>();
const tell = (): void => { for (const listener of listeners) listener(); };
const subscribe = (listener: Listener): (() => void) => {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
};

let version = 0;
const readVersion = (): number => version;

/** Every surface showing a valuation reads the holdings, trades and prices again. */
export function bumpInvestmentValuation(): void {
  version += 1;
  tell();
}

/** Changes whenever a holding, a trade or a price does: a read keyed on it stays current. */
export const useInvestmentValuationVersion = (): number =>
  useSyncExternalStore(subscribe, readVersion, readVersion);

export type UnreadValuation = 'failed' | 'trying';
/** Keyed by the surface that could not read, so leaving its page takes the notice with it. */
const unread = new Map<symbol, UnreadValuation>();

export function markValuationUnread(surface: symbol): void {
  unread.set(surface, 'failed');
  tell();
}
/** Only for a surface already marked: a first read is not a retry. */
export function markValuationTrying(surface: symbol): void {
  if (!unread.has(surface)) return;
  unread.set(surface, 'trying');
  tell();
}
export function clearValuationUnread(surface: symbol): void {
  if (unread.delete(surface)) tell();
}

const readUnread = (): UnreadValuation | null => {
  if (unread.size === 0) return null;
  return [...unread.values()].includes('failed') ? 'failed' : 'trying';
};
/** Whether a valuation on screen now stands on a read that failed. */
export const useUnreadValuation = (): UnreadValuation | null =>
  useSyncExternalStore(subscribe, readUnread, readUnread);
