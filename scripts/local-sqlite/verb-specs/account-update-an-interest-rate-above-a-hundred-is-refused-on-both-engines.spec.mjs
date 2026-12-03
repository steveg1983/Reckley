import { USER, EVERYDAY, accountRate, balanceIdentityHolds } from './_shared.mjs';

// The bound is the same on both engines; only the place that says no differs.
// The cloud's CHECK refuses the UPDATE, the local verb refuses the payload
// before a file is touched, by the field's name.
export default {
  invariant: 'RATE-1',
  title: 'an interest rate above 100 is refused on both engines and the stored rate is untouched',
  design: 'accounts_interest_rate_bounded (20261203150000, 0 to 100) in the cloud; crate::rate::InterestRate::parse refuses with interest_rate_out_of_range, and schema.sql carries the same CHECK under the same name behind it',
  consequence: 'a figure past 100 is a typing slip (45 meant as 4.5 is still inside; 450 is not), and an estimate built on it would put a loan\'s payoff at never',
  parity: 'match',

  command: {
    verb: 'update_account',
    payload: { id: EVERYDAY, user_id: USER, patch: { interest_rate: '100.5' } },
  },

  expect: {
    sqlite: { outcome: 'refused', error: 'interest_rate_out_of_range' },
    postgres: { outcome: 'refused', error: 'accounts_interest_rate_bounded' },
  },

  state: [
    accountRate(EVERYDAY, 'NULL'),
    balanceIdentityHolds(EVERYDAY),
  ],
};
