import { USER, EVERYDAY, accountRate, balanceIdentityHolds } from './_shared.mjs';

// M-1's ruling at a third scale. numeric(7,4) ROUNDS a fifth decimal place
// half away from zero and says nothing; the local column is an INTEGER count of
// ten-thousandths, so crate::rate refuses the input instead and writes nothing.
// The same decision MONEY-1 records for numeric(20,2) and MONEY-2 for
// numeric(20,8): refuse rather than round, at whatever scale the column has.
export default {
  invariant: 'MONEY-1',
  title: 'five decimal places on an interest rate: Postgres rounds it away silently, the local file refuses it',
  design: 'DESIGN.md §3.1 (refuse rather than round); numeric(7,4) since 20261203150000_account_interest_rate.sql; crate::rate::InterestRate::parse returns interest_rate_not_representable',
  consequence: 'a rate is the figure every month of a payoff estimate is multiplied by, so a rounding the owner was not told about is a rounding repeated for the life of the loan; small here, and the rule has to hold at every scale or it is a habit',
  parity: 'divergent',
  reason:
    'Postgres stores 4.12345 rounded to 4.1235 and reports nothing, because the column is numeric(7,4). '
    + 'The local InterestRate boundary refuses the input, so the rate is not written at all. DECIDED, not accidental: '
    + 'DESIGN.md §3.1, the ruling MONEY-1 and MONEY-2 record for the other two scales. The app sends the number the owner '
    + 'typed, so a form that allows a fifth place reaches this refusal on the desktop and the rounding in the cloud.',

  command: {
    verb: 'update_account',
    payload: { id: EVERYDAY, user_id: USER, patch: { interest_rate: '4.12345' } },
  },

  expect: {
    sqlite: { outcome: 'refused', error: 'interest_rate_not_representable' },
    postgres: { outcome: 'ok' },
  },

  state: [
    accountRate(EVERYDAY, { sqlite: 'NULL', postgres: '41235' }),
    balanceIdentityHolds(EVERYDAY),
  ],
};
