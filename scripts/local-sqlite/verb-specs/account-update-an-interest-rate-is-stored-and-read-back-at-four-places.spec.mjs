import {
  USER, EVERYDAY,
  accountRate, balanceOf, balanceIdentityHolds, writeInstants,
} from './_shared.mjs';

// Schema version 7. The rate the owner types on a loan, carried by both
// engines' account write and both engines' read, at the cloud's four places.
export default {
  invariant: 'READ-4',
  title: 'an interest rate set by an edit is stored to four places and read back as numeric(7,4) prints it',
  design: '20261203150000_account_interest_rate.sql (numeric(7,4), 0 to 100); scripts/local-sqlite/schema.sql accounts.interest_rate_e4; crate::rate::InterestRate',
  consequence: 'the payoff estimate is drawn from this figure. A rate that came back as a float, or as a different number of places, would move the estimated payoff date and the interest owed with no change the owner made',
  parity: 'match',

  command: {
    verb: 'update_account',
    payload: { id: EVERYDAY, user_id: USER, patch: { interest_rate: '4.1234' } },
  },

  expect: { outcome: 'ok' },
  rowDivergence: writeInstants,
  result: { interest_rate: '4.1234' },

  state: [
    accountRate(EVERYDAY, '41234'),
    // A rate is information, never money: nothing moved.
    balanceOf(EVERYDAY, '-25.00'),
    balanceIdentityHolds(EVERYDAY),
  ],
};
