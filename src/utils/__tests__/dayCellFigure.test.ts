import { describe, expect, it } from 'vitest';
import { dayCellFigure } from '../dayCellFigure';

describe('an amount in a day on a phone', () => {
  it.each([
    [0, '0'],
    [0.4, '0.40'],
    [12.5, '13'],
    [-50, '50'],
    [999.4, '999'],
    [999.6, '1k'],
    [1234.56, '1.2k'],
    [13950, '14k'],
    [999_600, '1m'],
    [1_036_003, '1.04m'],
  ])('%s reads %s', (amount, words) => {
    expect(dayCellFigure(amount)).toBe(words);
  });
});
