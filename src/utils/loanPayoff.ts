import { toDecimal, type DecimalInstance } from './decimal';

/**
 * WHEN WILL THIS LOAN BE PAID OFF, AND WHAT WILL THE INTEREST COME TO?
 *
 * An estimate, never a balance: nothing here is written anywhere, and it is
 * shown as "about". It answers from three things the person has told the app:
 * what is owed today (the account's balance), the interest rate they typed on
 * the account, and the money expected INTO the account (the regular payment
 * they confirmed, and anything they added by hand).
 *
 * ── THE INTEREST MODEL ──────────────────────────────────────────────────────
 * Interest is worked out for each day on what is owed that day, at the yearly
 * rate over 365, and ADDED TO WHAT IS OWED ONCE A MONTH, on the monthly
 * anniversary of today. That is how most UK mortgages and personal loans
 * charge (daily interest, charged monthly). Interest that has built up but
 * not yet been added does not itself earn interest.
 *
 * A lender's own figures will differ a little: their charging day, a 366-day
 * year, fees, a rate that changes. So every figure this returns is an
 * estimate and the screen says so.
 *
 * ── WHAT COUNTS AS A PAYMENT ────────────────────────────────────────────────
 * Only money IN. Money expected OUT of a loan account (a lender's interest
 * charge that the person confirmed as recurring) is left out by the caller:
 * the rate is what models interest here, and counting the charge as well
 * would take it twice.
 *
 * ── MONEY ───────────────────────────────────────────────────────────────────
 * Decimal throughout. Interest is rounded to the penny, half up, when it is
 * added, as a statement would show it.
 */

export interface LoanPayment {
  /** The day it is expected, YYYY-MM-DD. */
  date: string;
  /** A positive figure. */
  amount: number;
}

export interface LoanPayoffInput {
  /** What is owed today, as a positive figure. */
  owed: number;
  /** The yearly interest rate, as a percentage: 4.5 for 4.5%. Zero is a real rate. */
  annualRatePercent: number;
  /** Money expected into the account from today to `until`, in any order. */
  payments: readonly LoanPayment[];
  /** The person's local day, YYYY-MM-DD. */
  today: string;
  /** The last day `payments` was projected to, YYYY-MM-DD. */
  until: string;
}

export type LoanPayoff =
  /** Nothing is owed, so there is nothing to project. */
  | { status: 'nothing-owed' }
  /** Nothing is expected into the account, so no date can be named. */
  | { status: 'no-payments' }
  | {
      status: 'paid-off';
      /** The day of the payment that clears it. */
      payoffDate: string;
      /** How many payments it takes, the last one included. */
      paymentCount: number;
      /** The last payment, which is what is left and no more. */
      finalPayment: number;
      /** The interest from today to the end. */
      interest: number;
    }
  | {
      /** Still owed on the last day looked at. */
      status: 'not-paid-off';
      owedAtEnd: number;
      /** The interest from today to that day. */
      interest: number;
      /** False when the payments do not cover the interest: what is owed is not going down. */
      reducing: boolean;
    };

const dayParts = (day: string): [number, number, number] => {
  const [year, month, date] = day.split('-').map(Number);
  return [year, month, date];
};

const dayNumber = (day: string): number => {
  const [year, month, date] = dayParts(day);
  return Math.round(Date.UTC(year, month - 1, date) / 86_400_000);
};

const pad = (n: number): string => String(n).padStart(2, '0');

/** `day` plus whole calendar months, on the same day of the month, clamped to a short month's end. */
export const monthsAfter = (day: string, months: number): string => {
  const [year, month, date] = dayParts(day);
  const first = new Date(Date.UTC(year, month - 1 + months, 1));
  const lastDate = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
  return `${first.getUTCFullYear()}-${pad(first.getUTCMonth() + 1)}-${pad(Math.min(date, lastDate))}`;
};

/**
 * THE INTEREST STEP, the one model this file describes: daily interest on what
 * is owed, at the yearly rate over 365, added to what is owed on each monthly
 * anniversary of `today`. The payoff estimate below and the Forecast tab's
 * interest line (utils/forecastInterestLine) both walk it, so the note and the
 * line cannot disagree about what a month of interest is.
 *
 * Interest builds only while something is owed: a day on which nothing is
 * owed (a loan overpaid on the forecast) adds none.
 */
export interface InterestClock {
  /** Carry the clock to `day`: interest for the days passed, charged at each monthly anniversary on the way. */
  advanceTo(day: string): void;
  /** A payment in, or any other change to what is owed: a positive amount pays it down. */
  pay(amount: DecimalInstance): void;
  /** What is owed, the interest charged so far included. */
  owed(): DecimalInstance;
  /** Interest built up since the last charge and not yet added, to the penny. */
  accrued(): DecimalInstance;
  /** Every charge added so far. */
  charged(): DecimalInstance;
}

export function createInterestClock(owedToday: DecimalInstance, annualRatePercent: number, today: string): InterestClock {
  const dailyRate = toDecimal(annualRatePercent).dividedBy(100).dividedBy(365);
  let owed = owedToday;
  let accrued: DecimalInstance = toDecimal(0);
  let charged: DecimalInstance = toDecimal(0);
  let cursor = today;
  let month = 1;
  let nextCharge = monthsAfter(today, month);

  const accrue = (to: string): void => {
    if (owed.greaterThan(0)) accrued = accrued.plus(owed.times(dailyRate).times(dayNumber(to) - dayNumber(cursor)));
    cursor = to;
  };

  return {
    advanceTo(day: string): void {
      while (nextCharge <= day) {
        accrue(nextCharge);
        const charge = accrued.toDecimalPlaces(2);
        owed = owed.plus(charge);
        charged = charged.plus(charge);
        accrued = toDecimal(0);
        month += 1;
        nextCharge = monthsAfter(today, month);
      }
      accrue(day);
    },
    pay(amount: DecimalInstance): void {
      owed = owed.minus(amount);
    },
    owed: () => owed,
    accrued: () => accrued.toDecimalPlaces(2),
    charged: () => charged,
  };
}

export function loanPayoff(input: LoanPayoffInput): LoanPayoff {
  const { today, until } = input;
  const opening = toDecimal(input.owed);
  if (!opening.greaterThan(0)) return { status: 'nothing-owed' };

  const payments = input.payments
    .filter(payment => payment.amount > 0 && payment.date <= until)
    // A payment dated before today has not arrived, so the earliest it can now is today.
    .map(payment => ({ date: payment.date < today ? today : payment.date, amount: toDecimal(payment.amount) }))
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  if (payments.length === 0) return { status: 'no-payments' };

  const clock = createInterestClock(opening, input.annualRatePercent, today);

  let count = 0;
  for (const payment of payments) {
    clock.advanceTo(payment.date);
    count += 1;
    // What clears it on this day: what is owed, and the interest built up since the last charge.
    const settlement = clock.owed().plus(clock.accrued());
    if (payment.amount.greaterThanOrEqualTo(settlement)) {
      return {
        status: 'paid-off',
        payoffDate: payment.date,
        paymentCount: count,
        finalPayment: settlement.toNumber(),
        interest: clock.charged().plus(clock.accrued()).toNumber(),
      };
    }
    clock.pay(payment.amount);
  }

  clock.advanceTo(until);
  const owedAtEnd = clock.owed().plus(clock.accrued());
  return {
    status: 'not-paid-off',
    owedAtEnd: owedAtEnd.toNumber(),
    interest: clock.charged().plus(clock.accrued()).toNumber(),
    reducing: owedAtEnd.lessThan(opening),
  };
}
