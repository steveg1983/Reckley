import { describe, expect, it } from 'vitest';
import { extremes, moneyColumnWidth } from './registerNarrowColumns';

describe('the register’s money columns in a narrow window', () => {
  it('never falls below the width of their headings', () => {
    expect(moneyColumnWidth([])).toBe(104);
    expect(moneyColumnWidth(['£1.00'])).toBe(104);
  });

  it('grows with the longest figure, and covers seven figures with a sign', () => {
    const hundreds = moneyColumnWidth(['£899.00']);
    const thousands = moneyColumnWidth(['£899.00', '£35,004.85']);
    expect(thousands).toBeGreaterThan(hundreds);
    // Inter's widest digits at weight 600 come to 117px, and the cell keeps 24.
    expect(moneyColumnWidth(['-£4,444,444.44'])).toBeGreaterThanOrEqual(117 + 24);
  });

  it('counts a currency written as letters', () => {
    expect(moneyColumnWidth(['CHF 35,004.85'])).toBeGreaterThan(moneyColumnWidth(['£35,004.85']));
  });

  it('finds both ends of a run of amounts, zero included', () => {
    expect(extremes([-40, 300, -25])).toEqual([-40, 300]);
    expect(extremes([])).toEqual([0, 0]);
  });
});
