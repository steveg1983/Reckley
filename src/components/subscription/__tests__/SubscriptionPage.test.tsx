import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import SubscriptionPage from '../SubscriptionPage';
import StripeService, { CheckoutRefused } from '../../../services/stripeService';
import type { UserSubscription } from '../../../types/subscription';

/**
 * BUYING A PLAN, CHANGING ONE, AND COMING BACK FROM PAYING (4 Dec 2026), read
 * before the first real payment was taken. A paying account that pressed
 * "Upgrade" was sent to a second checkout, which is a second subscription;
 * and the address Stripe returns to was never read, so somebody who had just
 * paid was shown the plans again as though nothing had happened.
 */

const getToken = vi.fn(async () => 'token');
// One session object for the life of the file, as Clerk's is for a sign-in:
// the page's effects are keyed on it.
const session = { getToken };
vi.mock('@clerk/clerk-react', () => ({
  useUser: () => ({ isSignedIn: true }),
  useSession: () => ({ session }),
  useAuth: () => ({ getToken })
}));

// The plans draw their prices through the preferences provider, which this
// page test does not mount; what a price looks like is PricingPlans' own test.
vi.mock('../../../hooks/useCurrencyDecimal', () => ({
  useCurrencyDecimal: () => ({
    displayCurrency: 'GBP',
    formatCurrency: (value: number | { toString: () => string }) => `£${value.toString()}`
  })
}));

const bought: UserSubscription = {
  id: 'sub_row',
  userId: '',
  plan: 'premium',
  tier: 'premium',
  status: 'active',
  stripeSubscriptionId: 'sub_123',
  currentPeriodStart: new Date('2026-11-01T00:00:00Z'),
  currentPeriodEnd: new Date('2026-12-01T00:00:00Z'),
  cancelAtPeriodEnd: false,
  scheduledChange: null,
  createdAt: new Date(),
  updatedAt: new Date()
};

const original = window.location;
const assign = vi.fn();

const standAt = (search: string): void => {
  Object.defineProperty(window, 'location', {
    configurable: true,
    value: {
      ...original,
      search,
      href: `https://app.test/subscription${search}`,
      pathname: '/subscription',
      hash: '',
      assign
    }
  });
};

describe('SubscriptionPage', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    assign.mockReset();
    getToken.mockResolvedValue('token');
    standAt('');
  });

  afterEach(() => {
    Object.defineProperty(window, 'location', { configurable: true, value: original });
  });

  it('an account with no plan is taken to checkout for the plan it chose', async () => {
    vi.spyOn(StripeService, 'getCurrentSubscription').mockResolvedValue(null);
    const checkout = vi.spyOn(StripeService, 'createCheckoutSession')
      .mockResolvedValue({ sessionId: 'cs_1', url: 'https://checkout.example/cs_1' });

    render(<SubscriptionPage />);
    fireEvent.click(await screen.findByRole('button', { name: /Choose Pro/ }));

    await waitFor(() => expect(assign).toHaveBeenCalledWith('https://checkout.example/cs_1'));
    expect(checkout).toHaveBeenCalledWith('pro', 'token', expect.anything());
  });

  it('a sign-in that could not be read is never shown as no plan, and Try again reads it', async () => {
    getToken.mockResolvedValueOnce('');
    vi.spyOn(StripeService, 'getCurrentSubscription').mockResolvedValue(bought);
    vi.spyOn(console, 'error').mockImplementation(() => undefined);

    render(<SubscriptionPage />);
    expect(await screen.findByText(/could not be checked just now/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Choose/ })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('heading', { name: 'Your plan' })).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByText(/could not be checked/)).not.toBeInTheDocument());
  });

  it('a plan already bought is changed in the billing portal, never bought a second time', async () => {
    vi.spyOn(StripeService, 'getCurrentSubscription').mockResolvedValue(bought);
    const checkout = vi.spyOn(StripeService, 'createCheckoutSession');
    const portal = vi.spyOn(StripeService, 'createPortalSession').mockResolvedValue('https://billing.example/p');

    render(<SubscriptionPage />);
    fireEvent.click(await screen.findByRole('button', { name: /plans/i }));
    fireEvent.click(await screen.findByRole('button', { name: /Upgrade/ }));

    await waitFor(() => expect(assign).toHaveBeenCalledWith('https://billing.example/p'));
    expect(portal).toHaveBeenCalledWith('token');
    expect(checkout).not.toHaveBeenCalled();
  });

  it('a checkout the server refused as a second subscription says so', async () => {
    vi.spyOn(StripeService, 'getCurrentSubscription').mockResolvedValue(null);
    vi.spyOn(StripeService, 'createCheckoutSession')
      .mockRejectedValue(new CheckoutRefused('already', 'already_subscribed'));
    vi.spyOn(console, 'error').mockImplementation(() => undefined);

    render(<SubscriptionPage />);
    fireEvent.click(await screen.findByRole('button', { name: /Choose Premium/ }));

    expect(await screen.findByRole('alert')).toHaveTextContent(/already has a plan/);
    expect(assign).not.toHaveBeenCalled();
  });

  it('a checkout that could not start says nothing was charged, not that the plan could not be checked', async () => {
    vi.spyOn(StripeService, 'getCurrentSubscription').mockResolvedValue(null);
    vi.spyOn(StripeService, 'createCheckoutSession').mockRejectedValue(new Error('down'));
    vi.spyOn(console, 'error').mockImplementation(() => undefined);

    render(<SubscriptionPage />);
    fireEvent.click(await screen.findByRole('button', { name: /Choose Premium/ }));

    expect(await screen.findByRole('alert')).toHaveTextContent(/Nothing has been charged/);
    expect(screen.queryByText(/could not be checked/)).not.toBeInTheDocument();
  });

  describe('inside the iPhone app, where nothing is sold', () => {
    beforeEach(() => {
      window.Capacitor = { isNativePlatform: () => true };
    });

    afterEach(() => {
      delete window.Capacitor;
    });

    it('says the plan could not be checked, not that there is none', async () => {
      getToken.mockResolvedValueOnce('');
      vi.spyOn(console, 'error').mockImplementation(() => undefined);
      render(<SubscriptionPage />);
      expect(await screen.findByRole('alert')).toHaveTextContent(/could not be checked/);
      expect(screen.queryByText('No plan')).not.toBeInTheDocument();
    });

    it('a bought plan is named, with no door to billing and no plans to see', async () => {
      vi.spyOn(StripeService, 'getCurrentSubscription').mockResolvedValue(bought);

      render(<SubscriptionPage />);

      expect(await screen.findByRole('heading', { name: 'Premium' })).toBeInTheDocument();
      expect(screen.getByText(/Renews on/)).toBeInTheDocument();
      expect(screen.getByText('Plans cannot be bought or changed in the iPhone app.')).toBeInTheDocument();
      expect(screen.queryByRole('button')).not.toBeInTheDocument();
      expect(screen.queryByRole('link')).not.toBeInTheDocument();
    });

    it('an account with no plan is told what that means, and shown no price', async () => {
      vi.spyOn(StripeService, 'getCurrentSubscription').mockResolvedValue(null);

      render(<SubscriptionPage />);

      expect(await screen.findByRole('heading', { name: 'No plan' })).toBeInTheDocument();
      expect(screen.getByText(/read-only/)).toBeInTheDocument();
      expect(screen.queryByText(/£/)).not.toBeInTheDocument();
      expect(screen.queryByRole('button')).not.toBeInTheDocument();
    });
  });

  it('back from paying, the plan is waited for and then said to be active', async () => {
    standAt('?success=true');
    const replaceState = vi.spyOn(window.history, 'replaceState').mockImplementation(() => undefined);
    vi.spyOn(StripeService, 'getCurrentSubscription').mockResolvedValue(bought);

    render(<SubscriptionPage />);

    expect(await screen.findByText(/Your Premium plan is active/)).toBeInTheDocument();
    expect(replaceState).toHaveBeenCalledWith(null, '', '/subscription');
  });

  it('the thank-you for paying does not follow the person onto the plans', async () => {
    standAt('?success=true');
    vi.spyOn(window.history, 'replaceState').mockImplementation(() => undefined);
    vi.spyOn(StripeService, 'getCurrentSubscription').mockResolvedValue(bought);

    render(<SubscriptionPage />);
    await screen.findByText(/Your Premium plan is active/);
    fireEvent.click(screen.getByRole('button', { name: /plans/i }));

    expect(await screen.findByRole('button', { name: /Upgrade/ })).toBeInTheDocument();
    expect(screen.queryByText(/is active/)).not.toBeInTheDocument();
  });

  it('back from paying with the plan not yet written, nobody is told it is active', async () => {
    standAt('?success=true');
    vi.spyOn(window.history, 'replaceState').mockImplementation(() => undefined);
    vi.spyOn(StripeService, 'getCurrentSubscription').mockResolvedValue(null);

    render(<SubscriptionPage />);

    expect(await screen.findByText(/your plan is being set up/)).toBeInTheDocument();
    expect(screen.queryByText(/is active/)).not.toBeInTheDocument();
  });
});
