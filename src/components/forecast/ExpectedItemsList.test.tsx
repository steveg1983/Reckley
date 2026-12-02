import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import ExpectedItemsList from './ExpectedItemsList';
import type { ExpectedItem, ExpectedItems, ExpectedState } from '../../utils/expectedItems';

vi.mock('../../hooks/useCurrencyDecimal', () => ({
  useCurrencyDecimal: () => ({
    formatCurrency: (n: number) => (Number(n) < 0 ? `(£${Math.abs(Number(n)).toFixed(2)})` : `£${Number(n).toFixed(2)}`),
  }),
}));

/** Every payee and figure invented: the repo is public. */
const item = (date: string, label: string, amount: number, state: ExpectedState, about = false): ExpectedItem => ({
  accountId: 'acc-1', date, label, amount, direction: amount < 0 ? 'out' : 'in',
  patternKey: `k-${label}`, kind: 'payment', counterpartAccountId: null, cadence: 'monthly', cadenceLabel: 'monthly', about, state,
});

const items: ExpectedItems = {
  expected: [
    item('2026-11-28', 'WATER CO', -40, 'late'),
    item('2026-12-10', 'ENERGY CO', -53.5, 'upcoming', true),
    item('2026-12-20', 'STREAMFLIX', -10.99, 'upcoming'),
  ],
  dropped: [item('2026-11-15', 'OLD GYM', -30, 'dropped')],
  patternCount: 4,
};

describe('ExpectedItemsList', () => {
  it('draws nothing when nothing is expected and nothing was dropped', () => {
    const { container } = render(<ExpectedItemsList items={{ expected: [], dropped: [], patternCount: 2 }} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('says what the rows are: a forecast, not in the ledger, not in any balance', () => {
    render(<ExpectedItemsList items={items} currency="GBP" />);
    const section = screen.getByRole('region', { name: 'Expected' });
    expect(within(section).getByText(/3 items over the next 30 days, from the regular payments, income and transfers you have confirmed/)).toBeInTheDocument();
    expect(within(section).getByText(/not in your ledger and not counted in any balance here/)).toBeInTheDocument();
  });

  it('puts the late first, worded as not yet seen, and an about figure says so', () => {
    render(<ExpectedItemsList items={items} />);
    const section = screen.getByRole('region', { name: 'Expected' });
    const rows = within(within(section).getAllByRole('list')[0]).getAllByRole('listitem');
    expect(rows).toHaveLength(3);
    expect(rows[0]).toHaveTextContent('WATER CO');
    expect(rows[0]).toHaveTextContent('Expected, not yet seen');
    // "about" inside the brackets, as part of the figure (owner, 2 Dec 2026).
    expect(rows[1]).toHaveTextContent('(about £53.50)');
    expect(rows[1]).not.toHaveTextContent('not yet seen');
    expect(rows[2]).toHaveTextContent('(£10.99)');
  });

  it('totals what is expected over the 30 days, in Decimal', () => {
    render(<ExpectedItemsList items={items} />);
    // −40 − 53.50 − 10.99
    expect(screen.getByText('Expected over the next 30 days').parentElement).toHaveTextContent('(£104.49)');
  });

  it('says what was dropped from the forecast, beneath the total', () => {
    render(<ExpectedItemsList items={items} />);
    const section = screen.getByRole('region', { name: 'Expected' });
    expect(within(section).getByText(/Not seen: dropped from the forecast/)).toBeInTheDocument();
    const dropped = within(section).getAllByRole('list')[1];
    expect(within(dropped).getByRole('listitem')).toHaveTextContent('OLD GYM');
  });

  it('draws the dropped alone when nothing is expected, and claims no total', () => {
    render(<ExpectedItemsList items={{ expected: [], dropped: items.dropped, patternCount: 1 }} />);
    expect(screen.getByText(/Not seen: dropped from the forecast/)).toBeInTheDocument();
    expect(screen.queryByText('Expected over the next 30 days')).not.toBeInTheDocument();
  });

  it('is not a set of transactions: nothing in it can be pressed', () => {
    render(<ExpectedItemsList items={items} />);
    const section = screen.getByRole('region', { name: 'Expected' });
    expect(within(section).queryByRole('button')).not.toBeInTheDocument();
    expect(within(section).queryByRole('checkbox')).not.toBeInTheDocument();
    expect(within(section).queryByRole('link')).not.toBeInTheDocument();
  });
});
