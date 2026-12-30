import type { Invoke } from '../services/local/coreTransport';
import { ratesChanged, ratesIn, type RateSource, type RateTable } from '../services/fx/rateSource';

/**
 * Exchange rates in a desktop window: the shell fetches them, and only while
 * the link is on. This file asks; `apps/desktop/src-tauri/src/rates.rs` keeps
 * the switch, checks it on every request and writes the address.
 */
export const readRatesLink = async (invoke: Invoke): Promise<boolean> => {
  try {
    return (await invoke('rates_link', {})) === true;
  } catch {
    // A shell that cannot say is a shell that will not fetch.
    return false;
  }
};

/**
 * @throws an `Error` whose message is the shell's own sentence, when the
 * answer could not be kept on this Mac.
 */
export const setRatesLink = async (invoke: Invoke, on: boolean): Promise<boolean> => {
  try {
    const now = (await invoke('rates_link_set', { on })) === true;
    ratesChanged();
    return now;
  } catch (error) {
    if (error instanceof Error) throw error;
    throw new Error(typeof error === 'string' && error !== '' ? error : 'That setting could not be saved on this Mac.');
  }
};

const daysIn = (body: unknown): Record<string, RateTable> | null => {
  if (typeof body !== 'object' || body === null || !('rates' in body)) return null;
  const { rates } = body;
  if (typeof rates !== 'object' || rates === null) return null;
  const days: Record<string, RateTable> = {};
  for (const [day, table] of Object.entries(rates)) {
    const read = ratesIn({ rates: table as unknown });
    if (read !== null) days[day] = read;
  }
  return days;
};

export const shellRateSource = (invoke: Invoke): RateSource => {
  const ask = async (asked: Record<string, unknown>): Promise<unknown> => {
    try {
      return await invoke('rates_fetch', { asked });
    } catch {
      return null;
    }
  };
  return {
    isLinked: () => readRatesLink(invoke),
    latest: async () => ratesIn(await ask({ what: 'latest' })),
    latestReference: async () => ratesIn(await ask({ what: 'latestReference' })),
    history: async (currencies, from, to) => daysIn(await ask({ what: 'history', currencies: [...currencies], from, to }))
  };
};
