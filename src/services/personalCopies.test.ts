import { beforeEach, describe, expect, it, vi } from 'vitest';
import { forgetPersonalCopies } from './personalCopies';

describe('forgetPersonalCopies', () => {
  beforeEach(() => localStorage.clear());

  it('removes names, balances and notices, for everybody who used the browser', () => {
    const personal = [
      'account_balance_a1', 'account_balance_a2',
      'recentActivities:user_1', 'recentActivities:user_2', 'recentActivities',
      'money_management_notifications', 'money_management_accounts',
      'money_management_categories',
      'financialSummaries', 'lastSummaryGenerated'
    ];
    for (const key of personal) localStorage.setItem(key, 'x');

    forgetPersonalCopies();

    expect(personal.filter((key) => localStorage.getItem(key) !== null)).toEqual([]);
  });

  it('leaves settings, and the two records that name nothing', () => {
    const kept = [
      'money_management_theme', 'wt_consent', 'wt_enc_key', 'dashboardKeyAccounts',
      'recentPaymentsMet:user_1', 'money_management_notification_dedupe'
    ];
    for (const key of kept) localStorage.setItem(key, 'x');

    forgetPersonalCopies();

    expect(kept.filter((key) => localStorage.getItem(key) === null)).toEqual([]);
  });

  it('does not stop the app opening when storage is refused', () => {
    const refused = vi.spyOn(window, 'localStorage', 'get').mockImplementation(() => {
      throw new Error('refused');
    });
    expect(() => forgetPersonalCopies()).not.toThrow();
    refused.mockRestore();
  });
});
