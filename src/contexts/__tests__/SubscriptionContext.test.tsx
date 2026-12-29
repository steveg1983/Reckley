import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { SubscriptionProvider, useSubscription } from '../SubscriptionContext';
import StripeService from '../../services/stripeService';
import { useHoldsPlan, useHoldsPro } from '../../hooks/useHoldsPro';
import type { SubscriptionPlan, UserSubscription } from '../../types/subscription';

// Only the auth and API boundaries are stubbed. StripeService stays real, so
// these tests exercise the same limit lookup the app runs in production.
const { mockState } = vi.hoisted(() => ({
  mockState: { tier: 'free' as SubscriptionPlan, signedIn: true }
}));

const TEST_USER_ID = 'user_test_subscription';

vi.mock('@clerk/clerk-react', () => ({
  useAuth: () => ({ getToken: async () => 'spec-token' }),
  useUser: () =>
    mockState.signedIn
      ? {
          isSignedIn: true,
          user: {
            id: TEST_USER_ID,
            primaryEmailAddress: { emailAddress: 'tester@example.test' },
            firstName: 'Tester',
            lastName: 'Example',
            fullName: 'Tester Example'
          }
        }
      : { isSignedIn: false, user: null }
}));

vi.mock('../../services/userIdService', () => ({
  userIdService: {
    ensureUserExists: vi.fn(async () => 'db-user-id')
  }
}));

vi.mock('../../services/subscriptionApiService', () => ({
  __esModule: true,
  default: {
    initializeUserProfile: vi.fn(async () => undefined)
  }
}));

/**
 * The server's answer to "what plan does this account hold", stood in for at
 * the one call that asks it. Everything else in StripeService stays real.
 */
const planFor = (tier: SubscriptionPlan): UserSubscription | null =>
  tier === 'free'
    ? null
    : {
        id: 'sub_test',
        userId: TEST_USER_ID,
        plan: tier,
        tier,
        status: 'active',
        billingPeriod: 'monthly',
        currentPeriodStart: new Date(),
        currentPeriodEnd: new Date(),
        cancelAtPeriodEnd: false,
        createdAt: new Date(),
        updatedAt: new Date()
      };

/**
 * THE REGRESSION THIS PINS (30 Nov 2026). The context read the plan from the
 * browser by the wrong id and found nothing for anybody, so the day bank feeds
 * became Pro-only every account was told they were not in its plan. It now
 * takes the server's answer, with the sign-in token, and a failure to get one
 * is "not known", never "none".
 */
describe('where the plan comes from, and what a failure means', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    mockState.tier = 'free';
    mockState.signedIn = true;
    localStorage.clear();
  });

  function PlanProbe(): React.JSX.Element {
    const { isLoading, error } = useSubscription();
    const pro = useHoldsPro();
    const plan = useHoldsPlan();
    return (
      <dl>
        <dd data-testid="loading">{String(isLoading)}</dd>
        <dd data-testid="error">{String(error !== null)}</dd>
        <dd data-testid="pro">{String(pro)}</dd>
        <dd data-testid="plan">{String(plan)}</dd>
      </dl>
    );
  }

  const renderPlanProbe = async (): Promise<void> => {
    render(
      <SubscriptionProvider>
        <PlanProbe />
      </SubscriptionProvider>
    );
    await waitFor(() => expect(screen.getByTestId('loading')).toHaveTextContent('false'));
  };

  it("asks the server, with the person's sign-in token", async () => {
    const ask = vi.spyOn(StripeService, 'getCurrentSubscription').mockResolvedValue(planFor('pro'));

    await renderPlanProbe();

    expect(ask).toHaveBeenCalledWith('spec-token');
    expect(screen.getByTestId('pro')).toHaveTextContent('true');
  });

  it('Premium holds a plan and does not hold Pro', async () => {
    vi.spyOn(StripeService, 'getCurrentSubscription').mockResolvedValue(planFor('premium'));

    await renderPlanProbe();

    expect(screen.getByTestId('pro')).toHaveTextContent('false');
  });

  it('an answer of "no plan" is known, and is no', async () => {
    vi.spyOn(StripeService, 'getCurrentSubscription').mockResolvedValue(null);

    await renderPlanProbe();

    expect(screen.getByTestId('error')).toHaveTextContent('false');
    expect(screen.getByTestId('pro')).toHaveTextContent('false');
    expect(screen.getByTestId('plan')).toHaveTextContent('false');
  });

  it('nobody signed in is "not known": a visitor has no plan to have ended', async () => {
    // Seen on the live site, 1 Dec 2026: a signed-out visitor at an address
    // the app has no page for was told "Your plan has ended". The provider
    // rests at "not loading, no plan" for them, and that was read as "none".
    mockState.signedIn = false;
    const ask = vi.spyOn(StripeService, 'getCurrentSubscription').mockResolvedValue(null);

    await renderPlanProbe();

    expect(ask).not.toHaveBeenCalled();
    expect(screen.getByTestId('error')).toHaveTextContent('false');
    expect(screen.getByTestId('plan')).toHaveTextContent('null');
    expect(screen.getByTestId('pro')).toHaveTextContent('null');
  });

  it('a person signing in is "not known" until the server has answered', async () => {
    // The provider is "not loading" while nobody is signed in, and stays so
    // after sign-in until two other requests have finished and the plan is
    // asked for. No banner may be drawn in that gap, on any page load.
    mockState.signedIn = false;
    let answer: (plan: UserSubscription | null) => void = () => undefined;
    const ask = vi.spyOn(StripeService, 'getCurrentSubscription').mockImplementation(
      () => new Promise<UserSubscription | null>((resolve) => { answer = resolve; })
    );
    // A new element each time: React skips a render given the same one.
    const tree = (): React.JSX.Element => (
      <SubscriptionProvider>
        <PlanProbe />
      </SubscriptionProvider>
    );
    const { rerender } = render(tree());
    await waitFor(() => expect(screen.getByTestId('loading')).toHaveTextContent('false'));

    mockState.signedIn = true;
    rerender(tree());
    // The gap itself: signed in, not loading, nothing asked yet.
    expect(screen.getByTestId('loading')).toHaveTextContent('false');
    expect(screen.getByTestId('plan')).toHaveTextContent('null');

    await waitFor(() => expect(ask).toHaveBeenCalled());
    expect(screen.getByTestId('plan')).toHaveTextContent('null');

    answer(null);
    await waitFor(() => expect(screen.getByTestId('plan')).toHaveTextContent('false'));
  });

  it('a lookup that fails is "not known": nothing may be held back on it', async () => {
    vi.spyOn(StripeService, 'getCurrentSubscription').mockRejectedValue(new Error('the server did not answer'));
    vi.spyOn(console, 'error').mockImplementation(() => undefined);

    await renderPlanProbe();

    expect(screen.getByTestId('error')).toHaveTextContent('true');
    expect(screen.getByTestId('pro')).toHaveTextContent('null');
  });
});
