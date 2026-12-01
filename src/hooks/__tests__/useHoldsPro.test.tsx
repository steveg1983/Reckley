import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook } from '@testing-library/react';
import { useHoldsPlan, useHoldsPro } from '../useHoldsPro';

/**
 * NOT KNOWN IS NEVER "NO" (owner, 29 Nov 2026: bank feeds are Pro). A screen
 * may say a plan lacks Pro only when the plan has actually been read.
 */

const state = vi.hoisted(() => ({
  value: undefined as undefined | { tier: string; isLoading: boolean; error: string | null; planRead: boolean },
}));

vi.mock('../../contexts/SubscriptionContext', () => ({
  useOptionalSubscription: () => state.value,
}));

describe('useHoldsPro', () => {
  beforeEach(() => {
    state.value = undefined;
  });

  it('is not known outside the plan provider', () => {
    expect(renderHook(() => useHoldsPro()).result.current).toBeNull();
  });

  it('is not known while the plan is loading', () => {
    state.value = { tier: 'free', isLoading: true, error: null, planRead: true };
    expect(renderHook(() => useHoldsPro()).result.current).toBeNull();
  });

  it('is not known when the plan could not be read', () => {
    state.value = { tier: 'free', isLoading: false, error: 'Failed to load subscription information', planRead: false };
    expect(renderHook(() => useHoldsPro()).result.current).toBeNull();
  });

  it('is not known until the server has answered for the person signed in', () => {
    // What a signed-out visitor has, and a signed-in person before the plan
    // is first asked for: not loading, no error, no plan. Read as "no", it
    // told a visitor with no account that their plan had ended (1 Dec 2026).
    state.value = { tier: 'free', isLoading: false, error: null, planRead: false };
    expect(renderHook(() => useHoldsPro()).result.current).toBeNull();
    expect(renderHook(() => useHoldsPlan()).result.current).toBeNull();
  });

  it('is yes for Pro, and no for Premium or no plan', () => {
    state.value = { tier: 'pro', isLoading: false, error: null, planRead: true };
    expect(renderHook(() => useHoldsPro()).result.current).toBe(true);
    state.value = { tier: 'premium', isLoading: false, error: null, planRead: true };
    expect(renderHook(() => useHoldsPro()).result.current).toBe(false);
    state.value = { tier: 'free', isLoading: false, error: null, planRead: true };
    expect(renderHook(() => useHoldsPro()).result.current).toBe(false);
  });
});

describe('useHoldsPlan', () => {
  beforeEach(() => {
    state.value = undefined;
  });

  it('is not known outside the provider, while loading, or when the plan could not be read', () => {
    expect(renderHook(() => useHoldsPlan()).result.current).toBeNull();
    state.value = { tier: 'free', isLoading: true, error: null, planRead: true };
    expect(renderHook(() => useHoldsPlan()).result.current).toBeNull();
    state.value = { tier: 'free', isLoading: false, error: 'Failed to load subscription information', planRead: false };
    expect(renderHook(() => useHoldsPlan()).result.current).toBeNull();
  });

  it('is yes for Premium and Pro, and no only for a plan known to be none', () => {
    state.value = { tier: 'premium', isLoading: false, error: null, planRead: true };
    expect(renderHook(() => useHoldsPlan()).result.current).toBe(true);
    state.value = { tier: 'pro', isLoading: false, error: null, planRead: true };
    expect(renderHook(() => useHoldsPlan()).result.current).toBe(true);
    state.value = { tier: 'free', isLoading: false, error: null, planRead: true };
    expect(renderHook(() => useHoldsPlan()).result.current).toBe(false);
  });
});
