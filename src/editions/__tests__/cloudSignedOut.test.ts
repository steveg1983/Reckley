/**
 * Every way out of a session ends in a boot with nobody signed in, so that boot
 * is where the browser's copies of a person's money are taken away.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderHook } from '@testing-library/react';
import { transactionCache } from '../../services/transactionCache';
import { useEditionSession } from '../cloud/session';

vi.mock('@clerk/clerk-react', () => ({ useUser: () => ({ user: null, isLoaded: true }) }));

describe('a boot with nobody signed in', () => {
  beforeEach(() => localStorage.clear());

  it('forgets the last person, and keeps the settings', async () => {
    const transactions = vi.spyOn(transactionCache, 'clear').mockResolvedValue();
    localStorage.setItem('account_balance_a1', '10');
    localStorage.setItem('recentActivities:user_1', '[]');
    localStorage.setItem('money_management_theme', 'dark');

    const { result } = renderHook(() => useEditionSession());
    await expect(result.current.prepare()).resolves.toMatchObject({ owner: false });

    expect(transactions).toHaveBeenCalled();
    expect(localStorage.getItem('account_balance_a1')).toBeNull();
    expect(localStorage.getItem('recentActivities:user_1')).toBeNull();
    expect(localStorage.getItem('money_management_theme')).toBe('dark');
  });
});
