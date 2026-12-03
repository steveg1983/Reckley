import {
  USER, NEW_ACCOUNT,
  accountLoanTerms, accountRate, balanceIdentityHolds,
} from './_shared.mjs';

// Schema version 7 (owner, 3 Dec 2026). Car finance: the interest for the
// whole term added at the start, and what was borrowed, the monthly payment
// and the number of payments. The cloud's writer sends each only when said
// (accountMapping.loanTermColumns), and the add-account form now says them.
export default {
  invariant: 'READ-4',
  title: 'a create keeps how interest is charged and a loan\'s three terms, money as money and the term as a whole number',
  design: '20261203150000_account_interest_rate.sql (interest_method, loan_amount_borrowed, loan_monthly_payment, loan_term_months); scripts/local-sqlite/schema.sql version 7; crate::verbs::create_account',
  consequence: 'the payoff note works out the interest over the whole loan, the flat rate and the APR from these three figures; a term or a payment that came back different would change every one of them with nothing the owner did',
  parity: 'match',

  command: {
    verb: 'create_account',
    payload: {
      id: NEW_ACCOUNT,
      user_id: USER,
      name: 'Car finance',
      type: 'loan',
      initial_balance: '-13200.00',
      currency: 'GBP',
      interest_method: 'added',
      loan_amount_borrowed: '12000.00',
      loan_monthly_payment: '275.00',
      loan_term_months: 48,
    },
  },

  expect: { outcome: 'ok' },

  rowDivergence: {
    created_at: 'the instant of the write, on two clocks and in two transactions',
    updated_at: 'the same instant, and the same two clocks',
  },

  result: {
    id: NEW_ACCOUNT,
    type: 'loan',
    balance: '-13200.00',
    interest_rate: null,
    interest_method: 'added',
    loan_amount_borrowed: '12000.00',
    loan_monthly_payment: '275.00',
    loan_term_months: 48,
  },

  state: [
    accountLoanTerms(NEW_ACCOUNT, 'added/1200000/27500/48'),
    accountRate(NEW_ACCOUNT, 'NULL'),
    balanceIdentityHolds(NEW_ACCOUNT),
  ],
};
