import { describe, expect, it } from 'vitest';
import { holdingLabel, nameWithSymbol } from './holdingLabel';
import { inLabelOrder } from './holdingOrder';

// Every security invented.
describe('what a holding is called', () => {
  it('says a name typed by hand once, as it was typed', () => {
    expect(holdingLabel({ symbol: 'EXAMPLE 9.5% NOTE 32', name: 'Example 9.5%  Note 32' })).toEqual({ title: 'Example 9.5%  Note 32', detail: null });
    expect(holdingLabel({ symbol: 'ACME', name: 'Acme' })).toEqual({ title: 'Acme', detail: null });
    expect(nameWithSymbol('Example Note', 'EXAMPLE NOTE')).toBe('Example Note');
  });

  it('puts a fund’s name before its code, by kind or by the look of the code', () => {
    expect(holdingLabel({ symbol: 'ABCDE', name: 'Sample Fund', assetType: 'mutual_fund' })).toEqual({ title: 'Sample Fund', detail: 'ABCDE' });
    for (const symbol of ['0P0000ZZZZ.L', 'GB00ZZZZZZZ0']) {
      expect(holdingLabel({ symbol, name: 'Sample Fund', assetType: 'other' })).toEqual({ title: 'Sample Fund', detail: symbol });
    }
  });

  it('keeps a share’s ticker first', () => {
    expect(holdingLabel({ symbol: 'ABC.L', name: 'Alphabet Soup', assetType: 'stock' })).toEqual({ title: 'ABC.L', detail: 'Alphabet Soup' });
    expect(nameWithSymbol('Alphabet Soup', 'ABC.L')).toBe('Alphabet Soup (ABC.L)');
    expect(nameWithSymbol('Alphabet Soup', null)).toBe('Alphabet Soup');
  });

  it('lists holdings by what they are called', () => {
    const fund = { symbol: '0P0000ZZZZ.L', name: 'Sample Fund' };
    const share = { symbol: 'ABC.L', name: 'Alphabet Soup' };
    expect(inLabelOrder([fund, share])).toEqual([share, fund]);
  });

  it('falls back to the symbol when there is no name', () => {
    expect(holdingLabel({ symbol: 'ABC.L', name: ' ' })).toEqual({ title: 'ABC.L', detail: null });
  });
});
