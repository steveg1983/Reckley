import { USER, EVERYDAY, accountLoanTerms, balanceIdentityHolds } from './_shared.mjs';

// Fifty years of monthly payments is the most the app takes; the bound is the
// same CHECK, under the same name, on both engines.
export default {
  invariant: 'RATE-1',
  title: 'a loan term past 600 monthly payments is refused on both engines and nothing is stored',
  design: 'accounts_loan_term_months_bounded (20261203150000, 1 to 600) in the cloud; the same CHECK under the same name in scripts/local-sqlite/schema.sql',
  consequence: 'a term the app cannot take is a typing slip, and the APR solved from it would be nonsense',
  parity: 'match',

  command: {
    verb: 'update_account',
    payload: { id: EVERYDAY, user_id: USER, patch: { loan_term_months: 601 } },
  },

  expect: { outcome: 'refused', error: 'accounts_loan_term_months_bounded' },

  state: [
    accountLoanTerms(EVERYDAY, 'NULL/NULL/NULL/NULL'),
    balanceIdentityHolds(EVERYDAY),
  ],
};
