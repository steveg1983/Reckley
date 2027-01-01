import { compareNames } from '../../utils/localeFormat';
import { holdingLabel } from './holdingLabel';
import type { InvestmentAssetType } from './holding';

/*
 * Apart from holdingLabel because the server reads that one: the reader's own
 * alphabet comes from the browser's settings, which a function must never load.
 */
/** Holdings in the order of what they are called; the ledger gives them by symbol. */
export const inLabelOrder = <T extends { symbol: string; name: string; assetType?: InvestmentAssetType }>(
  holdings: readonly T[]
): T[] => holdings.slice().sort((a, b) => compareNames(holdingLabel(a).title, holdingLabel(b).title));
