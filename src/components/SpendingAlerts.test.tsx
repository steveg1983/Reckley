/**
 * The Budget page's warnings panel: it is handed the cards' own figures, so
 * what is left to hold is which budgets it lists, what it says about them, and
 * that muting one is kept with the account.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import SpendingAlerts, { type WarnableBudget } from './SpendingAlerts';
import { preferences } from '../services/preferencesService';
import { MUTED_BUDGETS_KEY, parseMutedBudgets } from '../utils/budgetAlerts';

const settings = vi.hoisted(() => ({ alertThreshold: 80, budgetAlertsEnabled: true }));
vi.mock('../contexts/NotificationContext', () => ({ useNotifications: () => settings }));
vi.mock('../hooks/useCurrencyDecimal', () => ({
  useCurrencyDecimal: () => ({ formatCurrency: (value: number) => `£${value.toFixed(2)}` })
}));

const budget = (over: Partial<WarnableBudget> & { id: string; label: string }): WarnableBudget => ({
  caption: 'Weekly · 1 – 7 Dec 2026',
  allowance: 100,
  spent: 50,
  remaining: 50,
  percentage: 50,
  ...over
});

const BUDGETS = [
  budget({ id: 'b-food', label: 'Groceries', spent: 85, remaining: 15, percentage: 85 }),
  budget({ id: 'b-fuel', label: 'Fuel', spent: 120, remaining: -20, percentage: 120 }),
  budget({ id: 'b-gym', label: 'Gym' })
];

const show = (budgets: readonly WarnableBudget[] = BUDGETS): void => {
  render(<MemoryRouter><SpendingAlerts budgets={budgets} /></MemoryRouter>);
};

describe('SpendingAlerts', () => {
  beforeEach(() => {
    settings.alertThreshold = 80;
    settings.budgetAlertsEnabled = true;
  });
  afterEach(() => preferences.removeItem(MUTED_BUDGETS_KEY));

  it('lists the budgets at the threshold or past it, worst first, with the card’s figures', () => {
    show();
    const rows = screen.getAllByRole('listitem').map(row => row.textContent);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toContain('Fuel: 120% used');
    expect(rows[0]).toContain('£120.00 of £100.00, £20.00 over');
    expect(rows[1]).toContain('Groceries: 85% used');
    expect(rows[1]).toContain('£15.00 left');
  });

  it('uses the threshold from Settings', () => {
    settings.alertThreshold = 90;
    show();
    expect(screen.queryByText(/Groceries/)).toBeNull();
    expect(screen.getByText(/reaches 90%/)).toBeTruthy();
  });

  it('mutes a budget with the account’s settings, and lets it speak again', () => {
    show();
    fireEvent.click(screen.getByRole('button', { name: 'Mute Fuel' }));
    expect(parseMutedBudgets(preferences.getItem(MUTED_BUDGETS_KEY))).toEqual(['b-fuel']);
    expect(screen.queryByText(/£20.00 over/)).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Unmute Fuel' }));
    expect(parseMutedBudgets(preferences.getItem(MUTED_BUDGETS_KEY))).toEqual([]);
    expect(screen.getByText(/£20.00 over/)).toBeTruthy();
  });

  it('never says all is well while a muted budget is over', () => {
    preferences.setItem(MUTED_BUDGETS_KEY, JSON.stringify(['b-fuel']));
    show([BUDGETS[1], BUDGETS[2]]);
    expect(screen.getByText('No other budget has reached 80%.')).toBeTruthy();
    expect(screen.getByText('Fuel: 120% used')).toBeTruthy();
  });

  it('says when the bell is switched off', () => {
    settings.budgetAlertsEnabled = false;
    show();
    expect(screen.getByText(/nothing is put in the bell/)).toBeTruthy();
  });

  it('clears what the old panel left in the browser', () => {
    localStorage.setItem('spending-alerts', '[]');
    localStorage.setItem('alert-configs', '[]');
    show();
    expect(localStorage.getItem('spending-alerts')).toBeNull();
    expect(localStorage.getItem('alert-configs')).toBeNull();
  });
});

describe('parseMutedBudgets', () => {
  it('reads anything unreadable as none', () => {
    expect(parseMutedBudgets('nonsense')).toEqual([]);
    expect(parseMutedBudgets('{"a":1}')).toEqual([]);
    expect(parseMutedBudgets('["a",2]')).toEqual(['a']);
  });
});
