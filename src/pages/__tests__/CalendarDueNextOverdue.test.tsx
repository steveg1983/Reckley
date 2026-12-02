import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import Calendar from '../Calendar';
import { recurringAnswerKey } from '../../utils/suggestionDismissals';
import { normalisePayeeKey } from '../../utils/recurringDetection';

/**
 * ONE ANSWER FOR AN OVERDUE PAYMENT (owner, 2 Dec 2026). The Calendar's "Due
 * next" reads the same selector as the register's Expected list and the
 * Forecast tab, so an overdue payment is "Expected, not yet seen" on its own
 * date for a week and then drops out, here as there. Until 2 Dec the first
 * overdue occurrence was folded onto today whatever its age, so a payment
 * three weeks late was "due" here and dropped from the forecast.
 *
 * Every payee and figure invented.
 */

const TODAY = new Date(2025, 0, 20, 12, 0, 0);

/** Six monthly payments, the latest on `last`. */
const monthly = (description: string, last: Date) => Array.from({ length: 6 }, (_, i) => ({
  id: `${description}-${i}`,
  accountId: 'acc1',
  description,
  amount: -20,
  date: new Date(last.getFullYear(), last.getMonth() - i, last.getDate()),
  type: 'expense' as const,
  category: 'cat-x',
}));

const confirmed = (description: string) => ({
  id: `dis-${description}`,
  kind: 'recurring-confirmed',
  subjectKey: recurringAnswerKey('acc1', 'out', normalisePayeeKey(description)),
  subjectIds: [],
  dismissedAt: new Date(),
});

vi.mock('../../contexts/AppContextSupabase', () => ({
  useApp: () => ({
    // LATE WATER was due 16 Jan (four days ago); GONE QUIET was due 10 Jan
    // (ten days ago, past the week's grace) and is next due 10 Feb.
    transactions: [...monthly('LATE WATER', new Date(2024, 11, 16)), ...monthly('GONE QUIET', new Date(2024, 11, 10))],
    accounts: [{ id: 'acc1', name: 'Synthetic Current', type: 'current', balance: 0, openingBalance: 0 }],
    transactionSplits: [],
    categories: [],
    suggestionDismissals: [confirmed('LATE WATER'), confirmed('GONE QUIET')],
  }),
}));

vi.mock('../../hooks/useCurrencyDecimal', () => ({
  useCurrencyDecimal: () => ({
    formatCurrency: (amount: number) =>
      Number(amount) < 0 ? `(£${Math.abs(Number(amount)).toFixed(2)})` : `£${Number(amount).toFixed(2)}`,
  }),
}));

describe('Calendar: overdue payments read the shared selector', () => {
  beforeEach(() => {
    vi.setSystemTime(TODAY);
  });

  it('shows a payment four days late on its own date as not yet seen, and leaves out one ten days late', () => {
    render(
      <MemoryRouter>
        <Calendar />
      </MemoryRouter>
    );
    const panel = screen.getByText('Due in the next 30 days').closest('section') as HTMLElement;
    const rows = within(panel).getAllByRole('listitem');

    // 16 Jan, late, then 16 Feb, inside the 30 days.
    const late = rows.filter(row => row.textContent?.includes('LATE WATER'));
    expect(late).toHaveLength(2);
    expect(late[0]).toHaveTextContent('16 Jan');
    expect(late[0]).toHaveTextContent('Expected, not yet seen');
    expect(late[1]).toHaveTextContent('16 Feb');
    expect(late[1]).not.toHaveTextContent('not yet seen');

    // The 10 Jan occurrence is dropped; only the next one, 10 Feb, is due.
    const quiet = rows.filter(row => row.textContent?.includes('GONE QUIET'));
    expect(quiet).toHaveLength(1);
    expect(quiet[0]).toHaveTextContent('10 Feb');
    expect(quiet[0]).not.toHaveTextContent('not yet seen');
  });
});
