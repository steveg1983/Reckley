import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { isActivityQuiet, quietly } from './quietActivity';

describe('quietly', () => {
  // The shared setup may have pinned the date already; start from real time.
  beforeEach(() => {
    vi.useRealTimers();
    vi.useFakeTimers();
  });
  afterEach(() => { vi.useRealTimers(); });

  it('holds the bell while the work runs and until its last rows have settled', async () => {
    const seen = await quietly(async () => isActivityQuiet());
    expect(seen).toBe(true);
    expect(isActivityQuiet()).toBe(true);
    vi.runAllTimers();
    expect(isActivityQuiet()).toBe(false);
  });

  it('lets go when the work fails, and passes the failure on', async () => {
    await expect(quietly(() => Promise.reject(new Error('refused')))).rejects.toThrow('refused');
    vi.runAllTimers();
    expect(isActivityQuiet()).toBe(false);
  });
});
