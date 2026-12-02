import { describe, it, expect } from 'vitest';
import { aboutAmount } from './aboutAmount';

describe('aboutAmount (owner, 2 Dec 2026)', () => {
  it('puts "about" inside the brackets of money out, as part of the figure', () => {
    expect(aboutAmount('(£2,456.08)')).toBe('(about £2,456.08)');
  });

  it('puts it in front of anything else', () => {
    expect(aboutAmount('£402.50')).toBe('about £402.50');
    expect(aboutAmount('+£2,000.00')).toBe('about +£2,000.00');
  });
});
