/** The kinds of holding in words, shared by the one-holding form and the many-at-once one. */
import type { InvestmentAssetType } from './holding';

export const ASSET_TYPE_LABELS: Readonly<Record<InvestmentAssetType, string>> = {
  stock: 'Share',
  bond: 'Bond',
  etf: 'ETF',
  mutual_fund: 'Fund',
  crypto: 'Crypto',
  commodity: 'Commodity',
  real_estate: 'Property',
  other: 'Other'
};

/** Yahoo's own type words, mapped to the asset types the table admits. */
export function assetTypeFromLookup(type: string): InvestmentAssetType {
  const normalised = type.toLowerCase();
  if (normalised.includes('etf')) return 'etf';
  if (normalised.includes('fund')) return 'mutual_fund';
  if (normalised.includes('crypto')) return 'crypto';
  if (normalised.includes('bond')) return 'bond';
  // A depositary receipt is how an overseas share trades in New York.
  if (/equity|stock|depositary receipt/.test(normalised)) return 'stock';
  return 'other';
}
