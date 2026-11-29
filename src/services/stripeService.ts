/**
 * Stripe Service - Premium subscription management for Reckley
 * 
 * Features:
 * - Subscription creation and management
 * - Payment processing with Stripe Elements
 * - Webhook handling for real-time updates
 * - Feature access control
 * - Billing management
 */

// '/pure' is deliberate: the default '@stripe/stripe-js' entry injects the
// 234 KB js.stripe.com script as a SIDE EFFECT of the import — on every page
// of the app, including the dashboard. The pure entry defers injection until
// loadStripe() is actually called (checkout/billing flows). Trade-off: we
// forgo Stripe's all-pages fraud telemetry in exchange for not taxing every
// page view; fraud signals still collect on the payment pages themselves.
import { loadStripe } from '@stripe/stripe-js/pure';
import type { Stripe } from '@stripe/stripe-js';
import { formatCurrency as formatCurrencyDecimal } from '../utils/currency-decimal';
import type {
  SubscriptionPlan,
  UserSubscription,
  CreateSubscriptionRequest,
  CreateSubscriptionResponse,
  UpdateSubscriptionRequest,
  SubscriptionPreview,
  PaymentMethod,
  BillingHistory,
  FeatureLimits,
  SubscriptionProduct
} from '../types/subscription';

type FetchLike = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;
type Logger = Pick<Console, 'warn' | 'error'>;

interface StripeServiceDependencies {
  fetch?: FetchLike | null;
  loadStripe?: typeof loadStripe;
  apiBaseUrl?: string | null;
  locationOrigin?: string | null;
  publishableKey?: string | null;
  premiumPriceId?: string | null;
  proPriceId?: string | null;
  logger?: Logger;
}

interface NormalizedDependencies {
  fetch: FetchLike | null;
  loadStripe: typeof loadStripe;
  apiBaseUrl: string;
  locationOrigin: string;
  publishableKey: string;
  premiumPriceId: string;
  proPriceId: string;
  logger: Logger;
}

export class StripeService {
  private static stripe: Promise<Stripe | null> | null = null;
  private static dependencies: NormalizedDependencies = StripeService.getDefaultDependencies();
  
  static configure(overrides: StripeServiceDependencies = {}): void {
    const normalized = StripeService.normalizeOverrides(overrides);
    this.dependencies = { ...this.dependencies, ...normalized };
    if (overrides.publishableKey !== undefined || overrides.loadStripe !== undefined) {
      this.stripe = null;
    }
  }

  static resetForTesting(): void {
    this.dependencies = StripeService.getDefaultDependencies();
    this.stripe = null;
  }

  private static getDefaultDependencies(): NormalizedDependencies {
    const globalFetch =
      typeof fetch !== 'undefined' ? fetch.bind(globalThis) : null;
    const locationOrigin =
      typeof window !== 'undefined' && window.location ? window.location.origin : 'http://localhost:3000';
    const env = (typeof import.meta !== 'undefined' ? import.meta.env ?? {} : {}) as Record<string, string | undefined>;
    const logger = typeof console !== 'undefined' ? console : { warn: () => {}, error: () => {} };

    return {
      fetch: globalFetch,
      loadStripe,
      /**
       * SAME ORIGIN by default — a RELATIVE '/api/…', exactly as every other
       * service in this app addresses the API.
       *
       * It defaulted to 'http://localhost:3000', which is a URL that means
       * "this developer's own machine" in every browser that loads it. In
       * production that pointed the WHOLE billing surface — the subscription
       * status, the checkout, the cancel, Manage Billing — at a server the
       * user does not run: the request never reached Vercel (measured, 28
       * Aug: zero requests to /api/subscriptions/status in eighteen hours
       * while the owner's page failed to load his plan), and the owner, who
       * is Pro in the database, was shown Free with an error above it.
       *
       * The dev server proxies /api to the deployed app (vite.config.ts), so
       * a relative path is correct there too. VITE_API_BASE_URL still wins
       * where somebody genuinely points at another host; the localhost
       * fallback survives only where there is no window to be relative to
       * (node, tests).
       */
      apiBaseUrl: env.VITE_API_BASE_URL ?? env.VITE_API_URL ??
        (typeof window !== 'undefined' ? '' : 'http://localhost:3000'),
      locationOrigin,
      publishableKey: env.VITE_STRIPE_PUBLISHABLE_KEY ?? '',
      premiumPriceId: env.VITE_STRIPE_PREMIUM_PRICE_ID ?? env.STRIPE_PREMIUM_PRICE_ID ?? '',
      proPriceId: env.VITE_STRIPE_PRO_PRICE_ID ?? env.STRIPE_PRO_PRICE_ID ?? '',
      logger
    };
  }

  private static normalizeOverrides(overrides: StripeServiceDependencies): Partial<NormalizedDependencies> {
    const normalized: Partial<NormalizedDependencies> = {};
    if (overrides.fetch !== undefined) {
      normalized.fetch = overrides.fetch;
    }
    if (overrides.loadStripe !== undefined) {
      normalized.loadStripe = overrides.loadStripe!;
    }
    if (overrides.apiBaseUrl !== undefined) {
      normalized.apiBaseUrl = overrides.apiBaseUrl ?? '';
    }
    if (overrides.locationOrigin !== undefined) {
      normalized.locationOrigin = overrides.locationOrigin ?? '';
    }
    if (overrides.publishableKey !== undefined) {
      normalized.publishableKey = overrides.publishableKey ?? '';
    }
    if (overrides.premiumPriceId !== undefined) {
      normalized.premiumPriceId = overrides.premiumPriceId ?? '';
    }
    if (overrides.proPriceId !== undefined) {
      normalized.proPriceId = overrides.proPriceId ?? '';
    }
    if (overrides.logger !== undefined) {
      normalized.logger = overrides.logger;
    }
    return normalized;
  }
  
  /**
   * Initialize Stripe with publishable key
   */
  static getStripe(): Promise<Stripe | null> {
    if (!this.stripe) {
      const publishableKey = this.dependencies.publishableKey;
      if (!publishableKey || publishableKey === '') {
        this.dependencies.logger.warn('Stripe publishable key not configured - payment features will be disabled');
        this.stripe = Promise.resolve(null);
        return this.stripe;
      }
      this.stripe = this.dependencies.loadStripe(publishableKey);
    }
    return this.stripe;
  }

  /**
   * Get subscription plans configuration
   */
  static getSubscriptionPlans(): SubscriptionProduct[] {
    // ─ EVERY LINE BELOW IS SOMETHING THE APP DOES TODAY ─────────────────────
    //
    // Owner's ruling, 29 Nov 2026: two paid tiers, and a list that names only
    // what exists. The old lists promised "White-label options", "Priority
    // support", "Advanced forecasting" and "Bill reminders", none of which
    // existed, and "Custom categories" as a Pro feature that every account
    // already had. The Free plan's limits (5 accounts, 100 transactions a
    // month, 3 budgets, 3 goals) were displayed and never enforced anywhere,
    // and a 100-a-month cap could never have held a Microsoft Money history.
    //
    // Pro is the connected tier: bank feeds, which cost money to run per
    // connection, and the Claude connector (owner, 29 Nov 2026). Both carry every update to the app — part of
    // what a subscription pays for.
    //
    // 'free' stays as the state of an account with no plan. It is not offered
    // on the pricing grid. A new account starts with thirty days of Pro (the
    // database writes that row; see utils/subscriptionLive). A read-only state
    // after a plan ends is the next step (owner, same day).
    //
    // `yearlyPrice` is what checkout charges for a year: ten months' money.
    return [
      {
        id: 'free',
        name: 'No plan',
        tier: 'free',
        description: 'An account without a subscription',
        price: 0,
        currency: 'gbp',
        interval: 'month',
        stripePriceId: '',
        features: [],
        accounts: -1,
        transactions: -1,
        budgets: -1,
        goals: -1,
        advancedReports: false,
        csvExport: false,
        apiAccess: false,
        prioritySupport: false
      },
      {
        id: 'premium',
        name: 'Premium',
        tier: 'premium',
        description: 'Your whole ledger, kept properly, entered and imported by you',
        price: 5,
        yearlyPrice: 50,
        currency: 'gbp',
        interval: 'month',
        stripePriceId: this.dependencies.premiumPriceId || '',
        features: [
          'Unlimited accounts and transactions',
          'Import your Microsoft Money file, investments included',
          'Import CSV, OFX and QIF files from your bank',
          'A register with running balances, and reconciling to your statements',
          'Budgets, reports and net worth',
          'Investments, with holdings and prices',
          'Export to CSV and PDF, and back up your data at any time',
          'Every update to the app, as it ships'
        ],
        accounts: -1,
        transactions: -1,
        budgets: -1,
        goals: -1,
        advancedReports: true,
        csvExport: true,
        apiAccess: false,
        prioritySupport: false
      },
      {
        id: 'pro',
        name: 'Pro',
        tier: 'pro',
        description: 'Everything in Premium, with your banks and Claude connected',
        price: 8,
        yearlyPrice: 80,
        currency: 'gbp',
        interval: 'month',
        stripePriceId: this.dependencies.proPriceId || '',
        features: [
          'Everything in Premium',
          'Bank feeds: connect your UK banks through Open Banking',
          'New transactions arrive by themselves, ready to review',
          'Connect Claude to your ledger, to ask about your money and file it'
        ],
        isPopular: true,
        accounts: -1,
        transactions: -1,
        budgets: -1,
        goals: -1,
        advancedReports: true,
        csvExport: true,
        apiAccess: true,
        prioritySupport: false
      }
    ];
  }

  /**
   * Get feature limits for a subscription tier
   */
  static getFeatureLimits(tier: SubscriptionPlan): FeatureLimits {
    const plans = this.getSubscriptionPlans();
    // getSubscriptionPlans always lists Free first, so an unrecognised tier
    // fails closed onto it. Falling back to the plan itself rather than a
    // second copy of Free's numbers keeps one source of truth — the duplicate
    // fallbacks that used to live here are what hid the bug for so long.
    const plan = plans.find(p => p.tier === tier) ?? plans[0];

    return {
      accounts: plan.accounts,
      transactions: plan.transactions,
      budgets: plan.budgets,
      goals: plan.goals,
      // The plans express their paid-only capabilities as booleans; restating
      // them as allowances lets one gate answer for quota features and
      // capability features alike.
      customReports: plan.advancedReports ? -1 : 0,
      apiCalls: plan.apiAccess ? -1 : 0
    };
  }

  /**
   * Check if a feature is available for the user's subscription tier
   */
  static hasFeatureAccess(
    userTier: SubscriptionPlan,
    feature: keyof FeatureLimits
  ): boolean {
    const limit = this.getFeatureLimits(userTier)[feature];
    // -1 is unlimited; 0 is "this tier does not include the feature".
    return limit === -1 || limit > 0;
  }

  /**
   * Check if user is within usage limits
   */
  static isWithinLimits(
    userTier: SubscriptionPlan,
    currentUsage: number,
    limitType: 'accounts' | 'transactions' | 'budgets' | 'goals'
  ): boolean {
    const limits = this.getFeatureLimits(userTier);
    const limit = limits[limitType];
    
    // -1 means unlimited
    if (limit === -1) return true;
    
    return currentUsage < limit;
  }

  /**
   * Create a checkout session for subscription
   */
  static async createCheckoutSession(
    planType: 'premium' | 'pro',
    clerkToken: string,
    interval: 'month' | 'year' = 'month'
  ): Promise<{ sessionId: string; url: string }> {
    try {
      const fetchFn = this.ensureFetch();
      const response = await fetchFn(this.resolveUrl('/api/subscriptions/create-checkout'), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${clerkToken}`
        },
        body: JSON.stringify({
          planType,
          interval,
          successUrl: `${this.dependencies.locationOrigin}/subscription?success=true`,
          cancelUrl: `${this.dependencies.locationOrigin}/subscription`
        }),
      });

      if (!response.ok) {
        const error = await response.json();
        throw new Error(error.error || `Failed to create checkout: ${response.statusText}`);
      }

      const data = await response.json();
      return data.data;
    } catch (error) {
      this.dependencies.logger.error('Error creating checkout session:', error);
      throw error;
    }
  }

  /**
   * Create a new subscription (Legacy method for compatibility)
   */
  static async createSubscription(
    _request: CreateSubscriptionRequest
  ): Promise<CreateSubscriptionResponse> {
    // This method is not used anymore - we use createCheckoutSession instead
    throw new Error('Use createCheckoutSession instead');
  }

  /**
   * Update an existing subscription
   */
  static async updateSubscription(
    subscriptionId: string,
    request: UpdateSubscriptionRequest
  ): Promise<UserSubscription> {
    try {
      const fetchFn = this.ensureFetch();
      const response = await fetchFn(this.resolveUrl(`/api/subscriptions/${subscriptionId}`), {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(request),
      });

      if (!response.ok) {
        throw new Error(`Failed to update subscription: ${response.statusText}`);
      }

      return await response.json();
    } catch (error) {
      this.dependencies.logger.error('Error updating subscription:', error);
      throw error;
    }
  }

  /**
   * Cancel a subscription
   */
  static async cancelSubscription(
    subscriptionId: string,
    cancelAtPeriodEnd: boolean = true
  ): Promise<UserSubscription> {
    return this.updateSubscription(subscriptionId, { cancelAtPeriodEnd });
  }

  /**
   * Get subscription preview for plan change
   */
  static async getSubscriptionPreview(
    subscriptionId: string,
    newPriceId: string
  ): Promise<SubscriptionPreview> {
    try {
      const fetchFn = this.ensureFetch();
      const response = await fetchFn(
        this.resolveUrl(`/api/subscriptions/${subscriptionId}/preview?priceId=${encodeURIComponent(newPriceId)}`)
      );

      if (!response.ok) {
        throw new Error(`Failed to get subscription preview: ${response.statusText}`);
      }

      return await response.json();
    } catch (error) {
      this.dependencies.logger.error('Error getting subscription preview:', error);
      throw error;
    }
  }

  /**
   * Get user's current subscription
   */
  static async getCurrentSubscription(clerkToken?: string): Promise<UserSubscription | null> {
    try {
      // If no token provided, we can't make the request
      if (!clerkToken) {
        this.dependencies.logger.warn('No authentication token provided');
        return null;
      }

      const fetchFn = this.ensureFetch();
      const response = await fetchFn(this.resolveUrl('/api/subscriptions/status'), {
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${clerkToken}`
        }
      });

      if (response.status === 404) {
        return null; // No subscription found
      }

      if (!response.ok) {
        throw new Error(`Failed to get current subscription: ${response.statusText}`);
      }

      const data = await response.json();
      if (data.success && data.data.hasSubscription) {
        return {
          id: data.data.subscriptionId,
          userId: '',
          plan: data.data.planType as SubscriptionPlan,
          tier: data.data.planType as SubscriptionPlan,
          status: data.data.status,
          stripeCustomerId: data.data.customerId,
          stripeSubscriptionId: data.data.subscriptionId,
          currentPeriodStart: data.data.currentPeriodStart,
          currentPeriodEnd: data.data.currentPeriodEnd,
          trialEnd: data.data.trialEnd,
          cancelAtPeriodEnd: data.data.cancelAtPeriodEnd,
          billingPeriod: 'monthly',
          createdAt: new Date(),
          updatedAt: new Date()
        };
      }
      return null;
    } catch (error) {
      this.dependencies.logger.error('Error getting current subscription:', error);
      throw error;
    }
  }

  /**
   * Get billing history
   */
  static async getBillingHistory(): Promise<BillingHistory> {
    try {
      const fetchFn = this.ensureFetch();
      const response = await fetchFn(this.resolveUrl('/api/billing/history'));

      if (!response.ok) {
        throw new Error(`Failed to get billing history: ${response.statusText}`);
      }

      return await response.json();
    } catch (error) {
      this.dependencies.logger.error('Error getting billing history:', error);
      throw error;
    }
  }

  /**
   * Add a new payment method
   */
  static async addPaymentMethod(paymentMethodId: string): Promise<PaymentMethod> {
    try {
      const fetchFn = this.ensureFetch();
      const response = await fetchFn(this.resolveUrl('/api/billing/payment-methods'), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ paymentMethodId }),
      });

      if (!response.ok) {
        throw new Error(`Failed to add payment method: ${response.statusText}`);
      }

      return await response.json();
    } catch (error) {
      this.dependencies.logger.error('Error adding payment method:', error);
      throw error;
    }
  }

  /**
   * Set default payment method
   */
  static async setDefaultPaymentMethod(paymentMethodId: string): Promise<void> {
    try {
      const fetchFn = this.ensureFetch();
      const response = await fetchFn(this.resolveUrl(`/api/billing/payment-methods/${paymentMethodId}/default`), {
        method: 'PUT',
      });

      if (!response.ok) {
        throw new Error(`Failed to set default payment method: ${response.statusText}`);
      }
    } catch (error) {
      this.dependencies.logger.error('Error setting default payment method:', error);
      throw error;
    }
  }

  /**
   * Remove a payment method
   */
  static async removePaymentMethod(paymentMethodId: string): Promise<void> {
    try {
      const fetchFn = this.ensureFetch();
      const response = await fetchFn(this.resolveUrl(`/api/billing/payment-methods/${paymentMethodId}`), {
        method: 'DELETE',
      });

      if (!response.ok) {
        throw new Error(`Failed to remove payment method: ${response.statusText}`);
      }
    } catch (error) {
      this.dependencies.logger.error('Error removing payment method:', error);
      throw error;
    }
  }

  /**
   * Create a customer portal session for self-service billing
   */
  static async createPortalSession(clerkToken: string): Promise<string> {
    try {
      const fetchFn = this.ensureFetch();
      const response = await fetchFn(this.resolveUrl('/api/billing/portal'), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${clerkToken}`
        },
        body: JSON.stringify({
          returnUrl: `${this.dependencies.locationOrigin}/subscription`
        })
      });

      if (!response.ok) {
        throw new Error(`Failed to create portal session: ${response.statusText}`);
      }

      const { url } = await response.json();
      return url;
    } catch (error) {
      this.dependencies.logger.error('Error creating portal session:', error);
      throw error;
    }
  }

  /**
   * Format price for display
   */
  static formatPrice(amount: number, currency: string = 'usd'): string {
    return formatCurrencyDecimal(amount, currency.toUpperCase());
  }

  /**
   * Get plan by tier
   */
  static getPlanByTier(tier: SubscriptionPlan): SubscriptionProduct | undefined {
    return this.getSubscriptionPlans().find(plan => plan.tier === tier);
  }

  /**
   * Check if tier is higher than current tier
   */
  static isUpgrade(currentTier: SubscriptionPlan, newTier: SubscriptionPlan): boolean {
    const tierOrder: SubscriptionPlan[] = ['free', 'premium', 'pro'];
    const currentIndex = tierOrder.indexOf(currentTier);
    const newIndex = tierOrder.indexOf(newTier);
    return newIndex > currentIndex;
  }

  /**
   * Check if tier is lower than current tier
   */
  static isDowngrade(currentTier: SubscriptionPlan, newTier: SubscriptionPlan): boolean {
    const tierOrder: SubscriptionPlan[] = ['free', 'premium', 'pro'];
    const currentIndex = tierOrder.indexOf(currentTier);
    const newIndex = tierOrder.indexOf(newTier);
    return newIndex < currentIndex;
  }

  private static ensureFetch(): FetchLike {
    if (!this.dependencies.fetch) {
      throw new Error('Fetch API is not available. Provide a fetch implementation via StripeService.configure.');
    }
    return this.dependencies.fetch;
  }

  private static resolveUrl(path: string): string {
    if (/^https?:\/\//i.test(path)) {
      return path;
    }
    const base = (this.dependencies.apiBaseUrl ?? '').replace(/\/+$/, '');
    if (!path) {
      return base;
    }
    if (path.startsWith('/')) {
      return `${base}${path}`;
    }
    return `${base}/${path}`;
  }
}

// Export default instance
export default StripeService;
