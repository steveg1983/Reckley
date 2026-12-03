import { USER, EVERYDAY, accountLoanTerms, balanceIdentityHolds } from './_shared.mjs';

// The two words are the cloud's CHECK and the file's, under one name.
export default {
  invariant: 'RATE-1',
  title: 'an interest method other than reducing or added is refused on both engines, by the same constraint name',
  design: 'accounts_interest_method_known (20261203150000) in the cloud; the same CHECK under the same name in scripts/local-sqlite/schema.sql',
  consequence: 'the app reads any other word as "not said"; a stored word the app cannot read would be a setting the owner chose and cannot see',
  parity: 'match',

  command: {
    verb: 'update_account',
    payload: { id: EVERYDAY, user_id: USER, patch: { interest_method: 'flat' } },
  },

  expect: { outcome: 'refused', error: 'accounts_interest_method_known' },

  state: [
    accountLoanTerms(EVERYDAY, 'NULL/NULL/NULL/NULL'),
    balanceIdentityHolds(EVERYDAY),
  ],
};
