/**
 * A ledger day is the same day wherever the app is opened (30 Dec 2026). West
 * of Greenwich, 1 March was shown, and counted, as 28 February.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { asLedgerDate, dateFrom, dayOf, ledgerDate, ledgerDayOf } from './dayKey';
import { normalizeTransactionDates } from './dateBoundary';
import { formatShortDate } from './dateFormatter';
import { resolvePeriod } from '../hooks/usePeriod';
import type { Transaction } from '../types';

const zoneBefore = process.env.TZ;
const inZone = (zone: string): void => { process.env.TZ = zone; };
afterEach(() => {
  if (zoneBefore === undefined) delete process.env.TZ;
  else process.env.TZ = zoneBefore;
});

const ZONES = [
  'Pacific/Pago_Pago', 'Pacific/Honolulu', 'America/Los_Angeles', 'America/New_York', 'America/St_Johns',
  'America/Sao_Paulo', 'Atlantic/Azores', 'Europe/London', 'Europe/Paris', 'Asia/Dubai', 'Australia/Sydney'
];

/** As the database's `date` column, a JSON store and a Date held in London hand it over. */
const stored = (date: unknown): Transaction => {
  const row: Transaction = {
    id: 't', date: new Date(0), amount: -1, description: 'x', category: '', accountId: 'a', type: 'expense', cleared: false
  };
  return Object.assign(row, { date });
};

describe.each(ZONES)('a ledger day in %s', zone => {
  it('reads as itself by its local day and by its UTC day, every day of a year', () => {
    inZone(zone);
    for (let at = Date.UTC(2026, 0, 1); at < Date.UTC(2027, 0, 1); at += 86_400_000) {
      const day = new Date(at).toISOString().slice(0, 10);
      const held = ledgerDate(day);
      expect([dayOf(held), ledgerDayOf(held)]).toEqual([day, day]);
    }
  });

  it('is whole days from the next, through a clock change', () => {
    inZone(zone);
    for (const [a, b] of [['2026-03-07', '2026-03-09'], ['2026-10-31', '2026-11-02'], ['2026-03-28', '2026-03-30']]) {
      expect(ledgerDate(b).getTime() - ledgerDate(a).getTime()).toBe(2 * 86_400_000);
    }
  });

  it('is the same day however it was stored', () => {
    inZone(zone);
    const rows = normalizeTransactionDates([
      stored('2026-03-01'), stored('2026-03-01T00:00:00.000Z'), stored(new Date('2026-03-01T00:00:00.000Z'))
    ]);
    expect(rows.map(row => dayOf(row.date))).toEqual(['2026-03-01', '2026-03-01', '2026-03-01']);
    expect(formatShortDate('2026-03-01')).toBe('01/03/2026');
  });

  it('is counted in its own month', () => {
    inZone(zone);
    const { from, to } = resolvePeriod('last-month', '', '', new Date(2026, 3, 15));
    const counted = (day: string): boolean => {
      const time = ledgerDate(day).getTime();
      return from !== null && to !== null && time >= from.getTime() && time <= to.getTime();
    };
    expect(['2026-02-28', '2026-03-01', '2026-03-31', '2026-04-01'].map(counted)).toEqual([false, true, true, false]);
  });
});

describe('from London eastwards', () => {
  it('holds a day exactly where it always was, and leaves a Date alone', () => {
    inZone('Europe/London');
    expect(ledgerDate('2026-07-01').toISOString()).toBe('2026-07-01T00:00:00.000Z');
    const date = new Date('2026-07-01T09:30:00.000Z');
    expect(asLedgerDate(date)).toBe(date);
  });
});

describe('a moment', () => {
  it('stays that moment, so a time of day is never moved to midday', () => {
    inZone('America/New_York');
    expect(dateFrom('2026-03-01T03:15:00.000Z').toISOString()).toBe('2026-03-01T03:15:00.000Z');
  });
});
