import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, within, fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import Calendar from '../Calendar';
import { recurringAnswerKey } from '../../utils/suggestionDismissals';
import { normalisePayeeKey } from '../../utils/recurringDetection';
import { preferences, PORTABLE_PREFERENCE_KEYS } from '../../services/preferencesService';
import { CALENDAR_TRANSFERS_KEY } from '../../hooks/useCalendarShowsTransfers';

/**
 * TRANSFERS IN "DUE NEXT" ARE THE PERSON'S CHOICE (owner, 3 Dec 2026: "the
 * user should have the option to either not see them, or see them both. It
 * is a personal preference"). Off by default; on, both legs, each naming the
 * other account. Confirmed regular income is in the panel either way.
 *
 * Every payee and figure invented.
 */

const TODAY = new Date(2025, 0, 20, 12, 0, 0);

/** Six months, the latest on 10 Jan 2025, so the next is 10 Feb, inside 30 days. */
const sixMonths = <T,>(make: (date: Date, i: number) => T[]): T[] =>
  Array.from({ length: 6 }, (_, i) => make(new Date(2025, 0 - i, 10), i)).flat();

const confirmed = (accountId: string, direction: 'in' | 'out', description: string) => ({
  id: `dis-${description}`,
  kind: 'recurring-confirmed',
  subjectKey: recurringAnswerKey(accountId, direction, normalisePayeeKey(description)),
  subjectIds: [],
  dismissedAt: new Date(),
});

vi.mock('../../contexts/AppContextSupabase', () => ({
  useApp: () => ({
    transactions: [
      ...sixMonths((date, i) => [{
        id: `pay-${i}`, accountId: 'acc-current', description: 'EMPLOYER PAYROLL', amount: 2000,
        date, type: 'income' as const, category: 'cat-salary',
      }]),
      ...sixMonths((date, i) => [
        { id: `so-out-${i}`, accountId: 'acc-current', description: 'TO SAVER', amount: -300,
          date, type: 'transfer' as const, category: '', linkedTransferId: `so-in-${i}` },
        { id: `so-in-${i}`, accountId: 'acc-saver', description: 'TO SAVER', amount: 300,
          date, type: 'transfer' as const, category: '', linkedTransferId: `so-out-${i}` },
      ]),
    ],
    accounts: [
      { id: 'acc-current', name: 'Synthetic Current', type: 'current', balance: 0, openingBalance: 0 },
      { id: 'acc-saver', name: 'Synthetic Saver', type: 'savings', balance: 0, openingBalance: 0 },
    ],
    transactionSplits: [],
    categories: [],
    suggestionDismissals: [
      confirmed('acc-current', 'in', 'EMPLOYER PAYROLL'),
      confirmed('acc-current', 'out', 'TO SAVER'),
    ],
  }),
}));

vi.mock('../../hooks/useCurrencyDecimal', () => ({
  useCurrencyDecimal: () => ({
    formatCurrency: (amount: number) =>
      Number(amount) < 0 ? `(£${Math.abs(Number(amount)).toFixed(2)})` : `£${Number(amount).toFixed(2)}`,
  }),
}));

const panel = (): HTMLElement => screen.getByText('Due in the next 30 days').closest('section') as HTMLElement;

describe('Calendar: "Due next" and transfers', () => {
  beforeEach(() => {
    vi.setSystemTime(TODAY);
    preferences.removeItem(CALENDAR_TRANSFERS_KEY);
  });

  it('is off by default: confirmed income shows, the standing order does not', () => {
    render(<MemoryRouter><Calendar /></MemoryRouter>);
    const box = screen.getByRole('checkbox', { name: 'Show transfers between my accounts' });
    expect(box).not.toBeChecked();
    expect(within(panel()).getByText('EMPLOYER PAYROLL')).toBeInTheDocument();
    expect(within(panel()).getByText('+£2000.00')).toBeInTheDocument();
    expect(within(panel()).queryByText('TO SAVER')).not.toBeInTheDocument();
  });

  it('on, shows both legs, each in its own account and naming the other, and remembers the choice', () => {
    render(<MemoryRouter><Calendar /></MemoryRouter>);
    fireEvent.click(screen.getByRole('checkbox', { name: 'Show transfers between my accounts' }));

    const legs = within(panel()).getAllByRole('listitem').filter(li => li.textContent?.includes('TO SAVER'));
    expect(legs).toHaveLength(2);
    expect(legs.map(li => li.textContent)).toEqual(expect.arrayContaining([
      expect.stringContaining('Synthetic Current to Synthetic Saver'),
      expect.stringContaining('Synthetic Saver from Synthetic Current'),
    ]));
    expect(preferences.getItem(CALENDAR_TRANSFERS_KEY)).toBe('true');
  });

  it('travels with the account, like every other view preference', () => {
    expect(PORTABLE_PREFERENCE_KEYS).toContain(CALENDAR_TRANSFERS_KEY);
  });
});
