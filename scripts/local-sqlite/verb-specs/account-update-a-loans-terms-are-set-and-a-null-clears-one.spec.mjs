import {
  USER, EVERYDAY,
  accountLoanTerms, balanceOf, balanceIdentityHolds, writeInstants,
} from './_shared.mjs';

// Schema version 7 (owner, 3 Dec 2026). The settings screen sends only what
// changed, and a JSON null clears a term to "not said".
export default {
  invariant: 'READ-4',
  title: 'an edit sets how interest is charged and a loan\'s terms, and a null clears one and leaves the rest',
  design: '20261203150000_account_interest_rate.sql; crate::verbs::update_account AccountPatch; mapAccountToDb (null is kept, undefined dropped)',
  consequence: 'a term cleared on one engine and kept on the other would show a payoff estimate on the desktop that the web no longer draws, from a figure the owner removed',
  parity: 'match',

  command: {
    verb: 'update_account',
    payload: {
      id: EVERYDAY,
      user_id: USER,
      patch: {
        interest_method: 'reducing',
        loan_amount_borrowed: '9000.50',
        loan_monthly_payment: null,
        loan_term_months: 36,
      },
    },
  },

  expect: { outcome: 'ok' },
  rowDivergence: writeInstants,
  result: {
    interest_method: 'reducing',
    loan_amount_borrowed: '9000.50',
    loan_monthly_payment: null,
    loan_term_months: 36,
  },

  state: [
    accountLoanTerms(EVERYDAY, 'reducing/900050/NULL/36'),
    // Information, never money: nothing moved.
    balanceOf(EVERYDAY, '-25.00'),
    balanceIdentityHolds(EVERYDAY),
  ],
};
