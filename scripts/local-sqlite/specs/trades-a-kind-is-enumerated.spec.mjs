export default {
  invariant: 'B-3',
  title: 'a trade is one of five kinds',
  design: 'investment_events_kind_check, 20261204150000',
  consequence: 'every fold asks what a kind adds or removes, and one it cannot name would be read as a sale',
  parity: 'match',

  sqlite: {
    action: `
      INSERT INTO investment_events (id, user_id, account_id, security_name, event_date, kind, quantity_e8, amount_minor, source)
      VALUES ('e1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'a0000000-0000-0000-0000-000000000001', 'A Company', '2026-01-02', 'gift', 1, 1, 'manual');`,
    expect: { outcome: 'refused', message: 'investment_events_kind_check' },
  },

  postgres: {
    action: `
      INSERT INTO public.investment_events (id, user_id, account_id, security_name, event_date, kind, quantity, amount, source)
      VALUES ('e1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'a0000000-0000-0000-0000-000000000001', 'A Company', '2026-01-02', 'gift', 1, 1, 'manual');`,
    expect: { outcome: 'refused', message: 'investment_events_kind_check' },
  },
};
