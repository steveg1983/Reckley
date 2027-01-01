import {
  USER, EVERYDAY,
  balanceOf, balanceDrift, writeInstants,
} from './_shared.mjs';

// Diverged until 1 Jan 2027: the cloud wrote the opening balance alone.
export default {
  invariant: 'B-1',
  title: 'correcting an opening balance moves the balance by the same difference, on both engines',
  design: 'the ledger identity balance = initial_balance + Σ(amounts); set_opening_balance (20270101200000)',
  consequence: 'the fixture account holds one −25.00 row. Moving its opening balance from 0.00 to 100.00 must leave it at 75.00; leaving the balance alone leaves the account claiming −25.00 while its own rows add up to 75.00, and every figure derived from it is then wrong by exactly the correction',
  parity: 'match',

  command: {
    verb: 'update_account',
    payload: { id: EVERYDAY, user_id: USER, patch: { initial_balance: '100.00' } },
  },

  expect: { outcome: 'ok' },

  rowDivergence: writeInstants,

  result: { initial_balance: '100.00', balance: '75.00' },

  state: [
    balanceOf(EVERYDAY, '75.00'),
    balanceDrift(EVERYDAY, '0.00'),
  ],
};
