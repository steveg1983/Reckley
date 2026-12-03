import {
  USER, EVERYDAY,
  accountRate, balanceIdentityHolds, writeInstants,
} from './_shared.mjs';

// Zero is the value that proves the column: an interest-free loan really does
// say 0%, so "not said" cannot be zero.
export default {
  invariant: 'READ-4',
  title: 'an interest rate of zero is stored as zero, not as a rate nobody said',
  design: '20261203150000_account_interest_rate.sql: "NULL is not said … Zero is a real rate (an interest-free loan) and is not NULL"; crate::rate::InterestRate',
  consequence: 'the app draws a payoff estimate for 0% and withholds one when no rate is said. Storing zero as NULL would hide the estimate on every interest-free loan',
  parity: 'match',

  command: {
    verb: 'update_account',
    payload: { id: EVERYDAY, user_id: USER, patch: { interest_rate: '0' } },
  },

  expect: { outcome: 'ok' },
  rowDivergence: writeInstants,
  result: { interest_rate: '0.0000' },

  state: [
    accountRate(EVERYDAY, '0'),
    balanceIdentityHolds(EVERYDAY),
  ],
};
