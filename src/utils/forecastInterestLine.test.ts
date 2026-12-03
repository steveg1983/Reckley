import { describe, it, expect } from 'vitest';
import { forecastInterestLine, interestLineRate } from './forecastInterestLine';
import { loanPayoff } from './loanPayoff';
import { addDays, daysBetween } from './expectedItems';
import type { ForecastPoint } from './balanceForecast';

/**
 * The Forecast tab's second line: the forecast with the estimated interest
 * added on each monthly anniversary of today. Every figure invented.
 */

const TODAY = '2026-12-03';
const loan = { type: 'loan', interestRate: 12, interestMethod: null };

/** A day-end series from `opening`, with `payments` landing on their days. */
const seriesOf = (opening: number, until: string, payments: { date: string; amount: number }[]): ForecastPoint[] => {
  const points: ForecastPoint[] = [];
  let balance = opening;
  for (let offset = 0; offset <= daysBetween(TODAY, until); offset += 1) {
    const date = addDays(TODAY, offset);
    for (const payment of payments) if (payment.date === date) balance += payment.amount;
    points.push({ date, balance });
  }
  return points;
};

describe('forecastInterestLine', () => {
  it('adds a month of daily interest on the monthly anniversary, and nothing before it', () => {
    // 1,000 owed at 12%: 3 Dec to 3 Jan is 31 days, 1000 x 12% x 31/365 = 10.19.
    const line = forecastInterestLine(loan, seriesOf(-1000, '2027-01-03', []));
    expect(line?.points.find(point => point.date === '2027-01-02')?.balance).toBe(-1000);
    expect(line?.points.at(-1)).toEqual({ date: '2027-01-03', balance: -1010.19 });
    expect(line?.interest).toBe(10.19);
  });

  it('agrees with the payoff note to the penny, because both walk the same interest step', () => {
    const payments = ['2027-01-03', '2027-02-03', '2027-03-03'].map(date => ({ date, amount: 300 }));
    const series = seriesOf(-5000, '2027-03-03', payments);
    const line = forecastInterestLine(loan, series);
    const note = loanPayoff({ owed: 5000, annualRatePercent: 12, payments, today: TODAY, until: '2027-03-03' });
    expect(note.status).toBe('not-paid-off');
    if (note.status !== 'not-paid-off' || !line) return;
    // On a charging day nothing is left uncharged, so the two read the same.
    expect(line.points.at(-1)?.balance).toBe(-note.owedAtEnd);
    expect(line.interest).toBe(note.interest);
  });

  it('never changes the forecast it is drawn from', () => {
    const series = seriesOf(-1000, '2027-02-03', [{ date: '2027-01-10', amount: 100 }]);
    const copy = series.map(point => ({ ...point }));
    forecastInterestLine(loan, series);
    expect(series).toEqual(copy);
  });

  it('charges interest only on what is still owed once the forecast pays it down', () => {
    // 1,000 paid on 10 Dec: seven days at 12% on 1,000 = 2.30, charged on 3 Jan.
    // Then only that 2.30 is owed: 31 days = 0.02, charged 3 Feb (2.32 owed),
    // and 28 days = 0.02, charged 3 Mar.
    const line = forecastInterestLine(loan, seriesOf(-1000, '2027-03-03', [{ date: '2026-12-10', amount: 1000 }]));
    expect(line?.interest).toBe(2.34);
    expect(line?.points.at(-1)?.balance).toBe(-2.34);
  });

  it('charges nothing on a day when nothing is owed', () => {
    // Overpaid to +500 on 4 Dec: one day at 12% on 1,000 = 0.33, and none after.
    const line = forecastInterestLine(loan, seriesOf(-1000, '2027-02-03', [{ date: '2026-12-04', amount: 1500 }]));
    expect(line?.interest).toBe(0.33);
    expect(line?.points.at(-1)?.balance).toBe(499.67);
  });

  it('draws nothing where the rate adds nothing, or where interest is not added as it goes', () => {
    const series = seriesOf(-1000, '2027-02-03', []);
    expect(forecastInterestLine({ ...loan, interestRate: 0 }, series)).toBeNull();
    expect(forecastInterestLine({ ...loan, interestRate: null }, series)).toBeNull();
    expect(forecastInterestLine({ ...loan, interestMethod: 'added' }, series)).toBeNull();
    expect(forecastInterestLine({ ...loan, type: 'savings' }, series)).toBeNull();
    expect(forecastInterestLine(loan, seriesOf(500, '2027-02-03', []))).toBeNull();
    expect(forecastInterestLine(loan, [])).toBeNull();
  });

  it('reads a rate with no method said as added as it goes', () => {
    expect(interestLineRate({ type: 'mortgage', interestRate: 3.5 })).toBe(3.5);
    expect(interestLineRate({ type: 'liability', interestRate: 3.5, interestMethod: 'reducing' })).toBe(3.5);
    expect(interestLineRate({ type: 'credit', interestRate: 20 })).toBeNull();
  });
});
