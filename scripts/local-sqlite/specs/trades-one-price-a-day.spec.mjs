export default {
  invariant: 'B-3',
  title: 'a security has one price on a day',
  design: 'investment_prices UNIQUE (user_id, symbol, price_date), 20260827120000',
  consequence: 'two prices for one day would value the same holding two ways',
  parity: 'match',

  sqlite: {
    action: `
      INSERT INTO investment_prices (id, user_id, symbol, price_date, price_e8, source) VALUES
        ('e1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'AAAA.L', '2026-01-02', 1, 'manual'),
        ('e1000000-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111', 'AAAA.L', '2026-01-02', 2, 'quote');`,
    expect: { outcome: 'refused', message: 'UNIQUE constraint failed' },
  },

  postgres: {
    action: `
      INSERT INTO public.investment_prices (id, user_id, symbol, price_date, price, source) VALUES
        ('e1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'AAAA.L', '2026-01-02', 1, 'manual'),
        ('e1000000-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111', 'AAAA.L', '2026-01-02', 2, 'quote');`,
    expect: { outcome: 'refused', message: 'duplicate key value' },
  },
};
