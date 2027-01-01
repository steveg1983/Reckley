import { describe, expect, it } from 'vitest';
import { readStatementAmount } from './statementAmount';

const amount = (cell: string) => {
  const read = readStatementAmount(cell);
  return read.kind === 'amount' ? read.value : read.kind;
};

describe('readStatementAmount', () => {
  it.each([
    ['45.20', 45.2], ['-45.20', -45.2], ['+45.20', 45.2], ['.50', 0.5], ['45.', 45],
    ['£1,234.56', 1234.56], ['1,234', 1234], ['1,234,567.89', 1234567.89], ['$ 12.00', 12],
    ['(45.20)', -45.2], ['(£45.20)', -45.2], ['(-45.20)', -45.2], ['45.20-', -45.2],
    ['\u221245.20', -45.2], ["1'234.50", 1234.5], ['0.00', 0], ['-0.00', 0]
  ])('reads %s', (cell, expected) => {
    expect(amount(cell)).toBe(expected);
  });

  it.each([
    ['12,50', 12.5], ['-12,5', -12.5], ['1.234,56', 1234.56], ['-1.234.567,89 €', -1234567.89], ['1234,56', 1234.56]
  ])('reads the European %s with its comma as the decimal point', (cell, expected) => {
    expect(amount(cell)).toBe(expected);
  });

  it.each(['', '  ', '-', '--', '\u2013', '£-'])('calls %j blank', cell => {
    expect(amount(cell)).toBe('blank');
  });

  it.each(['abc', '12.34CR', 'N/A', '1.2.3', 'NaN', 'Infinity', '1e5', '0x1F', '1.234,567', '()'])(
    'refuses %s without throwing', cell => {
      expect(amount(cell)).toBe('unreadable');
    }
  );
});
