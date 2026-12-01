/**
 * Subscription Context - Manage subscription state and feature access
 * 
 * Features:
 * - Current subscription status
 * - Feature access control
 * - Usage limits tracking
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
  SubscriptionPlan,
  FeatureLimits,
  SubscriptionUsage
} from '../types/subscription';

const createDefaultUsage = (subscriptionId: string, featureLimits: FeatureLimits): SubscriptionUsageState => {
  const now = new Date();
  return {
    subscriptionId,
    period: {
      start: now,
      end: now
    },
    usage: {
      accounts: 0,
      transactions: 0,
      budgets: 0,
      goals: 0,
      storage: 0
    },
    limits: featureLimits,
    percentageUsed: {
      accounts: 0,
      transactions: 0,
      budgets: 0,
      goals: 0,
      storage: 0
    },
    lastCalculated: now
  };
};

interface SubscriptionContextType {
  // Subscription state
  subscription: UserSubscription | null;
  tier: SubscriptionPlan;
  limits: FeatureLimits;
  usage: SubscriptionUsageState | null;
  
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

  // Feature access methods
  hasFeature: (feature: keyof FeatureLimits) => boolean;
  canUseFeature: (feature: 'accounts' | 'transactions' | 'budgets' | 'goals', currentCount: number) => boolean;
  getRemainingUsage: (feature: 'accounts' | 'transactions' | 'budgets' | 'goals') => number;
  
  // Actions
  refreshSubscription: () => Promise<void>;
  updateUsage: (usage: Partial<SubscriptionUsageState>) => void;
}

const SubscriptionContext = createContext<SubscriptionContextType | undefined>(undefined);

interface SubscriptionProviderProps {
  children: ReactNode;
}

type SubscriptionUsageState = SubscriptionUsage & { lastCalculated?: Date };

export function SubscriptionProvider({ children }: SubscriptionProviderProps): React.JSX.Element {
  const { user, isSignedIn } = useUser();
  // Read through a ref so asking for a token never changes when the plan is
  // loaded: the effect below runs on sign-in and sign-out and nothing else.
  const { getToken } = useAuth();
  const getTokenRef = useRef(getToken);
  getTokenRef.current = getToken;
  const [subscription, setSubscription] = useState<UserSubscription | null>(null);
  const [usage, setUsage] = useState<SubscriptionUsageState | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  // Whose plan the server last answered for. See `planRead` on the context.
  const [planReadFor, setPlanReadFor] = useState<string | null>(null);
  const planRead = isSignedIn === true && user !== null && user !== undefined && planReadFor === user.id;

  // Get current tier
  const tier: SubscriptionPlan = subscription?.tier || subscription?.plan || 'free';

  // Get feature limits for current tier
  const limits = StripeService.getFeatureLimits(tier);

  const loadSubscriptionData = useCallback(async () => {
    if (!user) {
      setUsage(null);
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

      // Load usage data from localStorage or API
      const savedUsage = localStorage.getItem(`usage_${user.id}`);
      if (savedUsage) {
        setUsage(JSON.parse(savedUsage) as SubscriptionUsageState);
      } else {
        setUsage(createDefaultUsage(user.id, limits));
      }
    } catch (err) {
      console.error('Error loading subscription data:', err);
      setError('Failed to load subscription information');
      
      // Set free tier as fallback
      setSubscription(null);
      setPlanReadFor(null);
      setUsage(createDefaultUsage(user.id, limits));
    } finally {
      setIsLoading(false);
    }
  }, [user, limits]);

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
      setUsage(null);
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

  const updateUsage = (newUsage: Partial<SubscriptionUsage>) => {
    const baseUsage = usage ?? createDefaultUsage(user?.id ?? 'local', limits);
    const updatedUsage: SubscriptionUsageState = {
      ...baseUsage,
      ...newUsage,
      period: newUsage.period ?? baseUsage.period,
      usage: newUsage.usage ?? baseUsage.usage,
      percentageUsed: newUsage.percentageUsed ?? baseUsage.percentageUsed,
      lastCalculated: new Date()
    };
    
    setUsage(updatedUsage);
    
    // Save to localStorage
    if (user?.id) {
      localStorage.setItem(`usage_${user.id}`, JSON.stringify(updatedUsage));
    }
  };

  const hasFeature = (feature: keyof FeatureLimits): boolean => {
    return StripeService.hasFeatureAccess(tier, feature);
  };

  const canUseFeature = (
    feature: 'accounts' | 'transactions' | 'budgets' | 'goals',
    currentCount: number
  ): boolean => {
    return StripeService.isWithinLimits(tier, currentCount, feature);
  };

  const getRemainingUsage = (
    feature: 'accounts' | 'transactions' | 'budgets' | 'goals'
  ): number => {
    if (!usage) return 0;
    
    const limit = limits[feature];
    const currentUsage = usage.usage[feature];
    
    // -1 means unlimited
    if (limit === -1) return Infinity;
    
    return Math.max(0, limit - currentUsage);
  };

  const contextValue: SubscriptionContextType = {
    subscription,
    tier,
    limits,
    usage,
    isLoading,
    error,
    planRead,
    hasFeature,
    canUseFeature,
    getRemainingUsage,
    refreshSubscription,
    updateUsage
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

// HOC for feature gating components
interface WithFeatureGateProps {
  feature: keyof FeatureLimits;
  fallback?: ReactNode;
  children: ReactNode;
}

export function FeatureGate({ feature, fallback, children }: WithFeatureGateProps): React.JSX.Element {
  const { hasFeature } = useSubscription();
  
  if (!hasFeature(feature)) {
    if (fallback) {
      return <>{fallback}</>;
    }
    
    return (
      <div className="bg-gray-50 dark:bg-gray-800 border-2 border-dashed border-gray-300 dark:border-gray-600 rounded-lg p-6 text-center">
        <div className="text-gray-600 dark:text-gray-400">
          <h3 className="font-medium mb-2">Premium Feature</h3>
          <p className="text-sm mb-4">
            This feature is available with a Premium or Pro subscription.
          </p>
          <button
            onClick={() => window.location.href = '/subscription'}
            className="px-4 py-2 bg-[#1a2332] text-white rounded-lg hover:bg-[#2d3a4d] transition-colors text-sm"
          >
            Upgrade Now
          </button>
        </div>
      </div>
    );
  }
  
  return <>{children}</>;
}

// Hook for usage limits
export function useUsageLimit(
  feature: 'accounts' | 'transactions' | 'budgets' | 'goals'
) {
  const { canUseFeature, getRemainingUsage, limits, usage } = useSubscription();
  
  const currentUsage = usage?.usage?.[feature] || 0;
  // isWithinLimits answers "is there still room at this usage", so the current
  // count is what it wants. Passing currentUsage + 1 refused the last item the
  // plan actually allows — the 5th account on a limit of 5.
  const canAdd = canUseFeature(feature, currentUsage);
  const remaining = getRemainingUsage(feature);
  const limit = limits[feature];
  const isUnlimited = limit === -1;

  return {
    canAdd,
    remaining,
    limit,
    isUnlimited,
    currentUsage,
    // A zero allowance is fully used the moment the tier has it: dividing by it
    // would yield NaN, which renders as an empty progress bar and compares
    // false against every warning threshold.
    percentUsed: isUnlimited ? 0 : limit > 0 ? (currentUsage / limit) * 100 : 100
  };
}
