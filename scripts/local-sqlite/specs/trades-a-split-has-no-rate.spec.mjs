export default {
  invariant: 'B-3',
  title: 'a split carries no exchange rate',
  design: 'investment_events_fx_rate_shape, 20261226120000',
  consequence: 'no money moves in a split, so a rate on one would be a figure with nothing behind it',
  parity: 'match',

  sqlite: {
    action: `
      INSERT INTO investment_events (id, user_id, account_id, security_name, event_date, kind, quantity_e8, amount_minor, source, split_from_e8, fx_rate_e10)
      VALUES ('e1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'a0000000-0000-0000-0000-000000000001', 'A Company', '2026-01-02', 'split', 2, 0, 'manual', 1, 1);`,
    expect: { outcome: 'refused', message: 'investment_events_fx_rate_shape' },
  },

  postgres: {
    action: `
      INSERT INTO public.investment_events (id, user_id, account_id, security_name, event_date, kind, quantity, amount, source, split_from, fx_rate)
      VALUES ('e1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'a0000000-0000-0000-0000-000000000001', 'A Company', '2026-01-02', 'split', 2, 0, 'manual', 1, 1);`,
    expect: { outcome: 'refused', message: 'investment_events_fx_rate_shape' },
  },
};
