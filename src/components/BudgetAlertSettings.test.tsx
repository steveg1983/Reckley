import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import BudgetAlertSettings from './BudgetAlertSettings';
import { preferences } from '../services/preferencesService';
import { BUDGET_ALERT_VIEW_KEY } from '../utils/budgetAlerts';

vi.mock('../contexts/NotificationContext', () => ({
  useNotifications: () => ({
    budgetAlertsEnabled: true, setBudgetAlertsEnabled: vi.fn(), alertThreshold: 80, setAlertThreshold: vi.fn(),
  }),
}));

describe('BudgetAlertSettings, what the warnings are about', () => {
  afterEach(() => preferences.removeItem(BUDGET_ALERT_VIEW_KEY));

  it('follows the Budget page until a period is chosen, and can go back to it', () => {
    render(<BudgetAlertSettings />);
    const choice = screen.getByRole('combobox', { name: 'Warn me about' });
    expect(choice).toHaveDisplayValue('The same as the Budget page');

    fireEvent.change(choice, { target: { value: 'month' } });
    expect(preferences.getItem(BUDGET_ALERT_VIEW_KEY)).toBe('month');
    expect(choice).toHaveDisplayValue('This month');

    fireEvent.change(choice, { target: { value: '' } });
    expect(preferences.getItem(BUDGET_ALERT_VIEW_KEY)).toBeNull();
  });
});
