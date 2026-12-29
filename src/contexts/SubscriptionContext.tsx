/**
 * Subscription Context - which plan the person signed in holds
 * 
 * Features:
 * - Current subscription status
 * - Real-time subscription updates
 */

/* eslint-disable react-refresh/only-export-components */
import React, { createContext, useContext, useState, useEffect, useCallback, useRef, ReactNode } from 'react';
import { useAuth, useUser } from '@clerk/clerk-react';
import { userIdService } from '../services/userIdService';
import StripeService from '../services/stripeService';
import SubscriptionApiService from '../services/subscriptionApiService';
import type {
  UserSubscription,
  SubscriptionPlan
} from '../types/subscription';

interface SubscriptionContextType {
  // Subscription state
  subscription: UserSubscription | null;
  tier: SubscriptionPlan;
  
  // Loading states
  isLoading: boolean;
  error: string | null;
  /**
   * True only once the server has answered for the person signed in now.
   * `isLoading: false` alone does not say that: it is also what a signed-out
   * visitor has, and what a signed-in person has in the moments before the
   * plan is first asked for. Anything that would say "you hold no plan" must
   * ask this first (hooks/useHoldsPro).
   */
  planRead: boolean;

  // Actions
  refreshSubscription: () => Promise<void>;
}

const SubscriptionContext = createContext<SubscriptionContextType | undefined>(undefined);

interface SubscriptionProviderProps {
  children: ReactNode;
}

export function SubscriptionProvider({ children }: SubscriptionProviderProps): React.JSX.Element {
  const { user, isSignedIn } = useUser();
  // Read through a ref so asking for a token never changes when the plan is
  // loaded: the effect below runs on sign-in and sign-out and nothing else.
  const { getToken } = useAuth();
  const getTokenRef = useRef(getToken);
  getTokenRef.current = getToken;
  const [subscription, setSubscription] = useState<UserSubscription | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  // Whose plan the server last answered for. See `planRead` on the context.
  const [planReadFor, setPlanReadFor] = useState<string | null>(null);
  const planRead = isSignedIn === true && user !== null && user !== undefined && planReadFor === user.id;

  // Get current tier
  const tier: SubscriptionPlan = subscription?.tier || subscription?.plan || 'free';

  const loadSubscriptionData = useCallback(async () => {
    if (!user) {
      setSubscription(null);
      setPlanReadFor(null);
      return;
    }

    setIsLoading(true);
    setError(null);
    
    try {
      /**
       * THE PLAN COMES FROM THE SERVER'S OWN ANSWER (30 Nov 2026).
       *
       * This used to read `subscriptions` from the browser, looking the row up
       * by the id of the person's `user_profiles` row. That id is not the id
       * plans are filed under (`users.id`), so the lookup found nothing for
       * anybody and every account read as holding no plan. It went unnoticed
       * while nothing depended on it; the day bank feeds became Pro-only
       * (#680) it told every account, complimentary and paying alike, that
       * bank feeds were not in their plan, and stopped the automatic refresh.
       * And a lookup that FAILED was caught further down and returned as
       * "no plan" too.
       *
       * `/api/subscriptions/status` is what the Subscription page already
       * shows and what the server gates on: one reading, one rule
       * (utils/subscriptionLive). It answers null for no plan and THROWS when
       * it cannot answer, which is the difference this context must keep:
       * a failure lands in `error`, and "not known" is never "none".
       */
      const token = await getTokenRef.current();
      if (!token) {
        throw new Error('No sign-in token was available to read the plan with');
      }
      const subscriptionData = await StripeService.getCurrentSubscription(token);
      setSubscription(subscriptionData);
      setPlanReadFor(user.id);
    } catch (err) {
      console.error('Error loading subscription data:', err);
      setError('Failed to load subscription information');
      
      // Set free tier as fallback
      setSubscription(null);
      setPlanReadFor(null);
    } finally {
      setIsLoading(false);
    }
  }, [user]);

  useEffect(() => {
    if (isSignedIn && user) {
      // Ensure user exists in database first
      const initializeUser = async () => {
        const databaseId = await userIdService.ensureUserExists(
          user.id,
          user.primaryEmailAddress?.emailAddress || '',
          user.firstName || undefined,
          user.lastName || undefined
        );

        if (databaseId) {
          // Initialize user profile if needed
          await SubscriptionApiService.initializeUserProfile(
            user.id,
            user.primaryEmailAddress?.emailAddress || '',
            user.fullName || undefined
          ).catch(() => {
            // Profile might already exist, that's fine
          });

          // Load subscription data after profile is initialized
          loadSubscriptionData();
        }
      };

      initializeUser();
    } else {
      // Reset state when signed out
      setSubscription(null);
      setPlanReadFor(null);
      setIsLoading(false);
      setError(null);
    }
    // Only run when user signs in/out - NOT when loadSubscriptionData changes
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isSignedIn, user?.id]);

  const refreshSubscription = useCallback(async () => {
    await loadSubscriptionData();
  }, [loadSubscriptionData]);

  const contextValue: SubscriptionContextType = {
    subscription,
    tier,
    isLoading,
    error,
    planRead,
    refreshSubscription
  };

  return (
    <SubscriptionContext.Provider value={contextValue}>
      {children}
    </SubscriptionContext.Provider>
  );
}

// Custom hook for using subscription context
export function useSubscription(): SubscriptionContextType {
  const context = useContext(SubscriptionContext);
  if (!context) {
    throw new Error('useSubscription must be used within a SubscriptionProvider');
  }
  return context;
}

/**
 * The same context, or undefined when nothing provides it. For a hook that
 * must answer "not known" outside the provider (useHoldsPro) where throwing
 * would take a whole screen down over a question it can do without.
 */
export function useOptionalSubscription(): SubscriptionContextType | undefined {
  return useContext(SubscriptionContext);
}
