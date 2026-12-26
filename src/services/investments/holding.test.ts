import { describe, expect, it } from 'vitest';
import { toHoldings } from './holding';

// Every holding invented.
const row = (over: Record<string, unknown> = {}): Record<string, unknown> => ({
  id: 'h-1',
  account_id: 'acct-1',
  symbol: 'EXAMPLE NOTE 32',
  name: 'Example Note',
  quantity: '10',
  cost_basis: '1000',
  current_price: '100',
  currency: 'GBP',
  last_updated: '2026-02-01T00:00:00.000Z',
  ...over
});
const LATER = { id: 'h-2', account_id: 'acct-2', quantity: '5', current_price: '120', last_updated: '2026-11-01T00:00:00.000Z' };

describe('one share, one price', () => {
  it('gives every account the latest price any of them knows, with its date and value', () => {
    for (const rows of [[row(), row(LATER)], [row(LATER), row()]]) {
      const first = toHoldings(rows).find((holding) => holding.id === 'h-1');
      expect(first?.currentPrice?.toString()).toBe('120');
      expect(first?.marketValue?.toString()).toBe('1200');
      expect(first?.lastUpdated?.toISOString()).toBe('2026-11-01T00:00:00.000Z');
      expect(first?.costBasis.toString()).toBe('1000');
    }
  });

  it('prices a holding that has none from one that has', () => {
    const [first] = toHoldings([row({ current_price: null, last_updated: null }), row(LATER)]);
    expect(first.marketValue?.toString()).toBe('1200');
  });

  it('keeps a dated price over one with no date', () => {
    const second = toHoldings([row({ last_updated: null }), row(LATER)])[1];
    expect(second.currentPrice?.toString()).toBe('120');
  });

  it('leaves another currency, and another share, alone', () => {
    const [first] = toHoldings([row(), row({ ...LATER, currency: 'USD' }), row({ ...LATER, id: 'h-3', symbol: 'OTHER' })]);
    expect(first.currentPrice?.toString()).toBe('100');
  });
});
