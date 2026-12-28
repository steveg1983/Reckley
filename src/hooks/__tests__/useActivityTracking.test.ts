import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';

/**
 * The notification feed persists to localStorage. Before 2026-07-26 it used
 * ONE unscoped key, so signing in as a different user on the same device
 * showed the previous user's alerts — real account names and balance
 * movements. These tests pin the isolation: the store is keyed per user, a
 * user never reads another's entries, and the old unscoped entries are
 * deleted on sight.
 */
const mockUser = vi.hoisted(() => ({ current: { id: 'user_steve' } as { id: string } | null }));
vi.mock('@clerk/clerk-react', () => ({
  useUser: () => ({ user: mockUser.current }),
}));

type Feed = typeof import('../useActivityTracking');
/** A page load: the list is one per page, so each test starts a new page. */
const pageLoad = async (): Promise<Feed> => {
  vi.resetModules();
  return import('../useActivityTracking');
};

const sampleActivity = {
  type: 'account' as const,
  title: 'MAIN CURRENT ACCOUNT - Balance Updated',
  description: 'Balance changed',
  amount: 12.34,
};

describe('useActivityTracking', () => {
  beforeEach(() => {
    localStorage.clear();
    mockUser.current = { id: 'user_steve' };
  });

  it('persists under a key that names the user, and is there after a reload', async () => {
    const { useActivityTracking, logActivity } = await pageLoad();
    renderHook(() => useActivityTracking());
    act(() => logActivity(sampleActivity));

    expect(localStorage.getItem('recentActivities:user_steve')).toContain('MAIN CURRENT');
    expect(localStorage.getItem('recentActivities')).toBeNull();

    const again = await pageLoad();
    const { result } = renderHook(() => again.useActivityTracking());
    expect(result.current.activities.map((entry) => entry.title)).toEqual([sampleActivity.title]);
    expect(result.current.activities[0].timestamp).toBeInstanceOf(Date);
  });

  it("never shows one user's alerts to another", async () => {
    const { useActivityTracking, logActivity } = await pageLoad();
    const { result, rerender } = renderHook(() => useActivityTracking());
    act(() => logActivity(sampleActivity));
    expect(result.current.activities).toHaveLength(1);

    mockUser.current = { id: 'user_other' };
    rerender();
    expect(result.current.activities).toHaveLength(0);
    expect(result.current.counts.unread).toBe(0);
  });

  it('deletes the old unscoped entries wherever it finds them', async () => {
    localStorage.setItem('recentActivities', JSON.stringify([{ ...sampleActivity, id: 'x', timestamp: new Date().toISOString(), read: false }]));
    localStorage.setItem('lastActivityCheck', new Date().toISOString());

    const { useActivityTracking } = await pageLoad();
    const { result } = renderHook(() => useActivityTracking());

    expect(localStorage.getItem('recentActivities')).toBeNull();
    expect(localStorage.getItem('lastActivityCheck')).toBeNull();
    expect(result.current.activities).toHaveLength(0);
  });

  it('keeps the feed in memory only when nobody is signed in', async () => {
    mockUser.current = null;
    const { useActivityTracking, logActivity } = await pageLoad();
    const { result } = renderHook(() => useActivityTracking());
    act(() => logActivity(sampleActivity));

    expect(result.current.activities).toHaveLength(1);
    expect(Object.keys(localStorage).filter(k => k.startsWith('recentActivities'))).toHaveLength(0);
  });

  // Each place that drew the list held its own and saved it over the others',
  // so what was read in one came back unread with the next notice.
  it('is one list: read in one place is read in all, and stays read when more arrives', async () => {
    const { useActivityTracking, logActivity } = await pageLoad();
    const bell = renderHook(() => useActivityTracking());
    const badge = renderHook(() => useActivityTracking());
    act(() => logActivity(sampleActivity));
    expect(badge.result.current.getUnreadCount('account')).toBe(1);

    act(() => bell.result.current.markAllAsRead());
    expect(badge.result.current.getUnreadCount('account')).toBe(0);

    act(() => logActivity({ ...sampleActivity, type: 'transaction', title: 'New Transaction' }));
    for (const place of [bell, badge]) {
      expect(place.result.current.activities).toHaveLength(2);
      expect(place.result.current.getUnreadCount()).toBe(1);
      expect(place.result.current.getUnreadCount('account')).toBe(0);
    }
  });

  it('leaves out what older builds saved and nothing drew, and a list it cannot read', async () => {
    const saved = (type: string, id: string) => ({ ...sampleActivity, type, id, timestamp: new Date().toISOString(), read: false });
    localStorage.setItem('recentActivities:user_steve', JSON.stringify([saved('system', 'a'), saved('account', 'b'), saved('goal', 'c'), null]));
    const first = await pageLoad();
    expect(renderHook(() => first.useActivityTracking()).result.current.activities.map((entry) => entry.id)).toEqual(['b']);

    localStorage.setItem('recentActivities:user_steve', '{not json');
    const second = await pageLoad();
    expect(renderHook(() => second.useActivityTracking()).result.current.activities).toEqual([]);
  });

  it('follows another tab', async () => {
    const { useActivityTracking, logActivity } = await pageLoad();
    const { result } = renderHook(() => useActivityTracking());
    act(() => logActivity(sampleActivity));
    localStorage.removeItem('recentActivities:user_steve');
    act(() => { window.dispatchEvent(new StorageEvent('storage', { key: 'recentActivities:user_steve' })); });
    expect(result.current.activities).toEqual([]);
  });
});
