import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import AccountBanner from '../NewFeedbackBanner';

/**
 * A FAILED PAYMENT IS SAID ON EVERY SCREEN (owner, 27 Dec 2026), through the
 * strip as the layout draws it, over the real reading of the plan. It may only
 * be drawn when the server has said the payment failed.
 */

const state = vi.hoisted(() => ({
  value: undefined as
    | undefined
    | { tier: string; isLoading: boolean; error: string | null; planRead: boolean; subscription: { status: string } | null },
}));

vi.mock('../../contexts/SubscriptionContext', () => ({
  useOptionalSubscription: () => state.value,
}));
vi.mock('../../hooks/useNewFeedbackCount', () => ({ useNewFeedbackCount: () => null }));

const read = { tier: 'premium', isLoading: false, error: null, planRead: true, subscription: { status: 'past_due' } };

describe('the failed-payment strip', () => {
  beforeEach(() => {
    state.value = read;
  });
  afterEach(cleanup);

  it('says what happened, what follows, and the way out', () => {
    render(<AccountBanner />);

    const banner = screen.getByRole('status');
    expect(banner).toHaveTextContent(/last payment did not go through/);
    expect(banner).toHaveTextContent(/read-only, unless it is paid/);
    expect(screen.getByRole('link', { name: 'Update your card' })).toHaveAttribute('href', '/subscription');
  });

  it('draws nothing for a plan that is paid, or one that is not known', () => {
    for (const value of [
      { ...read, subscription: { status: 'active' } },
      { ...read, isLoading: true },
      { ...read, planRead: false },
      { ...read, error: 'Failed to load subscription information' },
      undefined,
    ]) {
      state.value = value;
      const { container, unmount } = render(<AccountBanner />);
      expect(container).toBeEmptyDOMElement();
      unmount();
    }
  });

  it('gives way to the plan having ended: one strip, never two', () => {
    state.value = { ...read, tier: 'free', subscription: null };
    render(<AccountBanner />);

    expect(screen.getAllByRole('status')).toHaveLength(1);
    expect(screen.getByRole('status')).toHaveTextContent(/Your plan has ended/);
  });

  it('inside the iPhone app it offers nothing to buy or change', () => {
    window.Capacitor = { isNativePlatform: () => true };
    try {
      render(<AccountBanner />);
      expect(screen.getByRole('status')).toHaveTextContent(/did not go through/);
      expect(screen.queryByRole('link')).not.toBeInTheDocument();
    } finally {
      delete window.Capacitor;
    }
  });
});
