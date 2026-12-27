import React from 'react';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import BillingDashboard from '../BillingDashboard';
import StripeService from '../../../services/stripeService';
import type { UserSubscription } from '../../../types/subscription';

/**
 * THE PAGE SAYS HOW A PLAN IS HELD (29 Nov 2026). It once told a complimentary
 * Pro account "You're currently on the free plan" and offered an upgrade,
 * because it fetched the plan a second time with no sign-in token. It now
 * draws the record it is given, and these pin the three ways to hold one.
 */

const getToken = vi.fn(async () => 'token');
vi.mock('@clerk/clerk-react', () => ({
  useAuth: () => ({ getToken })
}));

const inDays = (days: number): Date => new Date(Date.now() + days * 86_400_000);

const base: UserSubscription = {
  id: 'sub_row',
  userId: '',
  plan: 'pro',
  tier: 'pro',
  status: 'active',
  currentPeriodStart: new Date('2026-11-01T00:00:00Z'),
  currentPeriodEnd: new Date('2026-12-01T00:00:00Z'),
  cancelAtPeriodEnd: false,
  scheduledChange: null,
  createdAt: new Date(),
  updatedAt: new Date()
};

describe('BillingDashboard', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    getToken.mockResolvedValue('token');
  });

  it('a complimentary plan is named, with nothing to pay and no billing to manage', () => {
    render(<BillingDashboard subscription={base} onSeePlans={vi.fn()} />);

    expect(screen.getByRole('heading', { name: 'Pro' })).toBeInTheDocument();
    expect(screen.getByText(/Complimentary/)).toBeInTheDocument();
    expect(screen.queryByText(/free plan/i)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /upgrade/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /manage billing/i })).not.toBeInTheDocument();
  });

  it('a bought plan says when it renews and opens billing with Stripe', async () => {
    const portal = vi.spyOn(StripeService, 'createPortalSession').mockResolvedValue('https://billing.example/session');
    const assign = vi.fn();
    const original = window.location;
    Object.defineProperty(window, 'location', { configurable: true, value: { ...original, assign } });

    render(
      <BillingDashboard
        subscription={{ ...base, tier: 'premium', plan: 'premium', stripeSubscriptionId: 'sub_123' }}
        onSeePlans={vi.fn()}
      />
    );

    expect(screen.getByRole('heading', { name: 'Premium' })).toBeInTheDocument();
    expect(screen.getByText(/Renews on/)).toBeInTheDocument();
    expect(screen.queryByText(/Complimentary/)).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /manage billing/i }));
    await waitFor(() => expect(portal).toHaveBeenCalledWith('token'));
    // The same tab: a window opened after an await is blocked by Safari.
    expect(assign).toHaveBeenCalledWith('https://billing.example/session');
    Object.defineProperty(window, 'location', { configurable: true, value: original });
  });

  it('billing that will not open says so, and that the plan is unchanged', async () => {
    vi.spyOn(StripeService, 'createPortalSession').mockRejectedValue(new Error('down'));
    vi.spyOn(console, 'error').mockImplementation(() => undefined);

    render(
      <BillingDashboard subscription={{ ...base, stripeSubscriptionId: 'sub_123' }} onSeePlans={vi.fn()} />
    );

    fireEvent.click(screen.getByRole('button', { name: /manage billing/i }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/Nothing about your plan has changed/);
  });

  it('a failed payment is the one state that asks to be acted on', () => {
    render(
      <BillingDashboard
        subscription={{ ...base, status: 'past_due', stripeSubscriptionId: 'sub_123' }}
        onSeePlans={vi.fn()}
      />
    );
    expect(screen.getByText(/last payment did not go through/)).toBeInTheDocument();
  });

  it('a booked change of plan is said, and that the plan now held lasts until then', () => {
    render(
      <BillingDashboard
        subscription={{
          ...base,
          stripeSubscriptionId: 'sub_123',
          scheduledChange: { tier: 'premium', interval: 'month', at: '2026-12-01T12:00:00Z' }
        }}
        onSeePlans={vi.fn()}
      />
    );
    expect(
      screen.getByText('Changes to Premium, billed monthly, on 1 December 2026. You keep Pro until then.')
    ).toBeInTheDocument();
    expect(screen.queryByText(/Renews/)).not.toBeInTheDocument();
  });

  it('a booked change of billing alone keeps the plan', () => {
    render(
      <BillingDashboard
        subscription={{
          ...base,
          stripeSubscriptionId: 'sub_123',
          scheduledChange: { tier: 'pro', interval: 'year', at: '2026-12-01T12:00:00Z' }
        }}
        onSeePlans={vi.fn()}
      />
    );
    expect(screen.getByText('Stays on Pro, billed yearly from 1 December 2026.')).toBeInTheDocument();
  });

  it('never says a plan renews when that could not be checked', () => {
    render(
      <BillingDashboard
        subscription={{ ...base, stripeSubscriptionId: 'sub_123', scheduledChange: undefined }}
        onSeePlans={vi.fn()}
      />
    );
    expect(screen.getByText(/Paid until 1 December 2026\. What happens next could not be checked/)).toBeInTheDocument();
    expect(screen.queryByText(/Renews/)).not.toBeInTheDocument();
  });

  it('a cancelled plan says how long it lasts and that nothing is deleted', () => {
    render(
      <BillingDashboard
        subscription={{ ...base, cancelAtPeriodEnd: true, stripeSubscriptionId: 'sub_123' }}
        onSeePlans={vi.fn()}
      />
    );
    expect(screen.getByText(/You keep the plan until/)).toBeInTheDocument();
    expect(screen.getByText(/Nothing is deleted/)).toBeInTheDocument();
  });

  it('the sign-up trial counts its days, holds no card, and leads to the plans', () => {
    const onSeePlans = vi.fn();
    render(
      <BillingDashboard
        subscription={{ ...base, status: 'trialing', trialEnd: inDays(12) }}
        onSeePlans={onSeePlans}
      />
    );

    expect(screen.getByText(/Free trial, with 12 days left/)).toBeInTheDocument();
    expect(screen.getByText(/No card is held/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /manage billing/i })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Choose a plan' }));
    expect(onSeePlans).toHaveBeenCalledTimes(1);
  });
});
