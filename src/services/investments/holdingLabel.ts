/**
 * What a holding is called on screen.
 *
 * `symbol` is what prices and trades are matched by, so it is always there and
 * it is not always a name. Added by hand, it is the typed name in capitals, and
 * a list that printed both said the same thing twice. For a fund it is a code
 * nobody knows it by (26 Dec 2026). A share's ticker is how people know it, so
 * that still comes first.
 */
import { compareNames } from '../../utils/localeFormat';
import { hasLivePrice } from './livePrice';
import type { InvestmentAssetType } from './holding';

export interface HoldingLabel {
  /** What to call it. */
  title: string;
  /** The other half, or null when it would only repeat the title. */
  detail: string | null;
}

const plain = (text: string): string => text.trim().replace(/\s+/g, ' ').toUpperCase();

const sameWords = (a: string, b: string): boolean => plain(a) === plain(b);

/** Morningstar's fund codes, and ISINs: right for a price service, no name for a person. */
const CODE = /^(0P[A-Z0-9]{6,}(\.[A-Z]+)?|[A-Z]{2}[A-Z0-9]{9}[0-9])$/;

export function holdingLabel(holding: {
  symbol: string;
  name: string;
  assetType?: InvestmentAssetType;
}): HoldingLabel {
  const { symbol, assetType } = holding;
  const name = holding.name.trim();
  if (name === '') return { title: symbol, detail: null };
  if (sameWords(name, symbol)) return { title: name, detail: null };
  const nameFirst = assetType === 'mutual_fund' || CODE.test(plain(symbol)) || !hasLivePrice(symbol);
  return nameFirst ? { title: name, detail: symbol } : { title: symbol, detail: name };
}

/** Holdings in the order of what they are called; the ledger gives them by symbol. */
export const inLabelOrder = <T extends { symbol: string; name: string; assetType?: InvestmentAssetType }>(
  holdings: readonly T[]
): T[] => holdings.slice().sort((a, b) => compareNames(holdingLabel(a).title, holdingLabel(b).title));

/** "Name (SYMBOL)", or the name alone when the symbol would only repeat it. */
export const nameWithSymbol = (name: string, symbol: string | null): string =>
  symbol === null || symbol === '' || sameWords(name, symbol) ? name : `${name} (${symbol})`;
