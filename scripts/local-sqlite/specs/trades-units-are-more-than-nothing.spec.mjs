export default {
  invariant: 'B-3',
  title: 'a trade of no units is refused',
  design: 'investment_events.quantity CHECK (quantity > 0), 20260827200000',
  consequence: 'a trade of nothing divides a cost by zero',
  parity: 'match',

  sqlite: {
    action: `
      INSERT INTO investment_events (id, user_id, account_id, security_name, event_date, kind, quantity_e8, amount_minor, source)
      VALUES ('e1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'a0000000-0000-0000-0000-000000000001', 'A Company', '2026-01-02', 'buy', 0, 1, 'manual');`,
    expect: { outcome: 'refused', message: 'CHECK constraint failed' },
  },

  postgres: {
    action: `
      INSERT INTO public.investment_events (id, user_id, account_id, security_name, event_date, kind, quantity, amount, source)
      VALUES ('e1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'a0000000-0000-0000-0000-000000000001', 'A Company', '2026-01-02', 'buy', 0, 1, 'manual');`,
    expect: { outcome: 'refused', message: 'investment_events_quantity_check' },
  },
};
