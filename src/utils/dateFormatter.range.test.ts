import { describe, expect, it } from 'vitest';
import { isDayWithin } from './dateFormatter';
import { ledgerDate } from './dayKey';

describe('isDayWithin', () => {
  const start = ledgerDate('2026-06-01');
  const end = ledgerDate('2026-06-30');

  it('includes both ends', () => {
    expect(isDayWithin('2026-06-01', start, end)).toBe(true);
    expect(isDayWithin('2026-06-30', start, end)).toBe(true);
    expect(isDayWithin('2026-05-31', start, end)).toBe(false);
    expect(isDayWithin('2026-07-01', start, end)).toBe(false);
  });

  it('keeps one end when the other is cleared', () => {
    expect(isDayWithin('2026-05-31', start, null)).toBe(false);
    expect(isDayWithin('2027-01-01', start, null)).toBe(true);
    expect(isDayWithin('2026-07-01', null, end)).toBe(false);
    expect(isDayWithin('2020-01-01', null, null)).toBe(true);
  });
});
