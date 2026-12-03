import { toDecimal, type DecimalInstance } from './decimal';
import { createInterestClock } from './loanPayoff';
import { carriesInterestRate } from './interestRate';
import type { ForecastPoint } from './balanceForecast';
import type { InterestMethod } from '../types';

/**
 * THE FORECAST WITH ESTIMATED INTEREST, a second line on the Forecast tab
 * (owner, 3 Dec 2026).
 *
 * The forecast balance (utils/balanceForecast) moves only with what is
 * expected and entered. On a loan whose interest is added as it goes, the
 * lender's interest will move it too, and the person has told the app the
 * rate. This takes the forecast's own day-end series and walks the SAME
 * interest step the payoff note walks (utils/loanPayoff's createInterestClock):
 * daily interest on what is owed, added on each monthly anniversary of today.
 * So the note and the line cannot disagree about a month of interest.
 *
 * The main line is untouched: forecastBalance's output is read here and never
 * changed, so the Dashboard's warning and the phone's push, which read the
 * main line, still name the day the tab names. This line is an estimate, in
 * no balance, and drawn as one.
 *
 * Nothing for an account whose interest was added at the start (it is already
 * in what is owed), one with no rate said, or one where the rate adds nothing
 * over the horizon (0%, or nothing owed).
 */

export interface InterestLineAccount {
  type: unknown;
  interestRate?: number | null;
  interestMethod?: InterestMethod | null;
}

export interface InterestLinePoint {
  date: string;
  /** The forecast balance less every estimated interest charge to this day. */
  balance: number;
}

export interface ForecastInterestLine {
  points: InterestLinePoint[];
  /** The interest charged on the line from today to the horizon. */
  interest: number;
  rate: number;
}

/** The rate the line is drawn at, or null when no line is drawn for this account. */
export function interestLineRate(account: InterestLineAccount): number | null {
  if (!carriesInterestRate(account.type)) return null;
  if (account.interestMethod === 'added') return null;
  const rate = account.interestRate;
  return rate === null || rate === undefined || !Number.isFinite(rate) || rate <= 0 ? null : rate;
}

/**
 * The line, from the forecast's series (one point a day, today first, in the
 * app's sign: money owed is negative). Null when there is none to draw.
 */
export function forecastInterestLine(account: InterestLineAccount, series: readonly ForecastPoint[]): ForecastInterestLine | null {
  const rate = interestLineRate(account);
  if (rate === null || series.length === 0) return null;

  const today = series[0].date;
  const clock = createInterestClock(toDecimal(series[0].balance).negated(), rate, today);
  const points: InterestLinePoint[] = [{ date: today, balance: series[0].balance }];
  let previous: DecimalInstance = toDecimal(series[0].balance);
  for (const point of series.slice(1)) {
    clock.advanceTo(point.date);
    const balance = toDecimal(point.balance);
    // What moved the forecast that day moves what is owed the same way: money in pays it down.
    clock.pay(balance.minus(previous));
    previous = balance;
    points.push({ date: point.date, balance: balance.minus(clock.charged()).toNumber() });
  }

  const interest = clock.charged();
  if (!interest.greaterThan(0)) return null;
  return { points, interest: interest.toNumber(), rate };
}
