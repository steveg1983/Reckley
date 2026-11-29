/**
 * Supabase Subscription Service - Database operations for subscription management
 * 
 * Features:
 * - CRUD operations for subscription data
 * - Usage tracking and limits
 * - Payment method management
 * - Invoice history
 * - Feature access checks
 */

import { supabase } from '../lib/supabase';
import { toDecimal, toStorageNumber } from '../utils/decimal';
import { createScopedLogger } from '../loggers/scopedLogger';
import { isAppTrial, isLiveSubscription } from '../utils/subscriptionLive';
import type {
  UserSubscription,
  PaymentMethod,
  Invoice,
  SubscriptionUsage
} from '../types/subscription';

interface SubscriptionUsageRow {
  user_id: string;
  accounts_count: number;
  transactions_count: number;
  budgets_count: number;
  goals_count: number;
  last_calculated?: string | null;
}

interface SupabaseUserProfile {
  id: string;
  clerk_user_id: string;
  email: string;
  full_name?: string | null;
  subscription_tier?: string | null;
  subscription_status?: string | null;
  created_at?: string;
  updated_at?: string;
}

export class SupabaseSubscriptionService {
  private static logger = createScopedLogger('SupabaseSubscriptionService');

  // In-memory lock to prevent duplicate profile creation attempts
  // Maps clerk_user_id to a promise that resolves when profile creation completes
  private static profileCreationLocks = new Map<string, Promise<void>>();

  /**
   * Get current subscription for a user
   */
  static async getCurrentSubscription(userId: string): Promise<UserSubscription | null> {
    try {
      const { data, error } = await supabase!
        .from('subscriptions')
        .select('*')
        .eq('user_id', userId)
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle();

      if (error) {
        this.logger.error('Error getting current subscription', error as Error);
        throw error;
      }

      if (!data) return null;

      // A sign-up trial whose thirty days are over carries no plan: nothing
      // ends our own trial rows, so the end date is read here, by the same
      // rule the API uses (utils/subscriptionLive).
      const trialFacts = {
        status: data.status as string,
        stripeSubscriptionId: data.stripe_subscription_id as string | null,
        trialEnd: data.trial_end as string | null
      };
      if (isAppTrial(trialFacts) && !isLiveSubscription(trialFacts, new Date())) return null;

      return {
        id: data.id,
        userId: data.user_id,
        plan: data.tier,
        tier: data.tier,
        status: data.status,
        billingPeriod: 'monthly',
        stripeCustomerId: data.stripe_customer_id,
        stripeSubscriptionId: data.stripe_subscription_id,
        stripePriceId: data.stripe_price_id,
        currentPeriodStart: data.current_period_start ? new Date(data.current_period_start) : new Date(),
        currentPeriodEnd: data.current_period_end ? new Date(data.current_period_end) : new Date(),
        trialStart: data.trial_start ? new Date(data.trial_start) : undefined,
        trialEnd: data.trial_end ? new Date(data.trial_end) : undefined,
        cancelledAt: data.cancelled_at ? new Date(data.cancelled_at) : undefined,
        cancelAtPeriodEnd: data.cancel_at_period_end,
        createdAt: new Date(data.created_at),
        updatedAt: new Date(data.updated_at)
      };
    } catch (error) {
      this.logger.error('Error getting current subscription', error as Error);
      throw error;
    }
  }

  /**
   * Create or update subscription
   */
  static async upsertSubscription(subscription: Partial<UserSubscription>): Promise<UserSubscription> {
    try {
      const subscriptionData = {
        user_id: subscription.userId,
        stripe_subscription_id: subscription.stripeSubscriptionId,
        stripe_customer_id: subscription.stripeCustomerId,
        stripe_price_id: subscription.stripePriceId,
        tier: subscription.tier,
        status: subscription.status,
        current_period_start: subscription.currentPeriodStart?.toISOString(),
        current_period_end: subscription.currentPeriodEnd?.toISOString(),
        trial_start: subscription.trialStart?.toISOString(),
        trial_end: subscription.trialEnd?.toISOString(),
        cancelled_at: subscription.cancelledAt?.toISOString(),
        cancel_at_period_end: subscription.cancelAtPeriodEnd
      };

      const { data, error } = await supabase!
        .from('subscriptions')
        .upsert(subscriptionData, {
          onConflict: 'stripe_subscription_id'
        })
        .select()
        .single();

      if (error) throw error;

      return {
        id: data.id,
        userId: data.user_id,
        plan: data.tier,
        tier: data.tier,
        status: data.status,
        billingPeriod: 'monthly',
        stripeCustomerId: data.stripe_customer_id,
        stripeSubscriptionId: data.stripe_subscription_id,
        stripePriceId: data.stripe_price_id,
        currentPeriodStart: data.current_period_start ? new Date(data.current_period_start) : new Date(),
        currentPeriodEnd: data.current_period_end ? new Date(data.current_period_end) : new Date(),
        trialStart: data.trial_start ? new Date(data.trial_start) : undefined,
        trialEnd: data.trial_end ? new Date(data.trial_end) : undefined,
        cancelledAt: data.cancelled_at ? new Date(data.cancelled_at) : undefined,
        cancelAtPeriodEnd: data.cancel_at_period_end,
        createdAt: new Date(data.created_at),
        updatedAt: new Date(data.updated_at)
      };
    } catch (error) {
      this.logger.error('Error upserting subscription', error as Error);
      throw error;
    }
  }

  /**
   * Get subscription usage for a user
   *
   * Returns counts only. The allowances belong to the tier, not to the usage
   * row, so they are left to the caller that knows which plan the user is on —
   * this used to fill them with zeroes, which reads as "nothing is allowed".
   */
  static async getSubscriptionUsage(userId: string): Promise<Omit<SubscriptionUsage, 'limits'>> {
    try {
      const { data, error } = await supabase!
        .from('subscription_usage')
        .select('*')
        .eq('user_id', userId)
        .single<SubscriptionUsageRow>();

      if (error && error.code !== 'PGRST116') {
        throw error;
      }

      if (!data) {
        // Create initial usage record
        const { data: newData, error: insertError } = await supabase!
          .from('subscription_usage')
          .insert({
            user_id: userId,
            accounts_count: 0,
            transactions_count: 0,
            budgets_count: 0,
            goals_count: 0
          })
          .select()
          .single<SubscriptionUsageRow>();

        if (insertError) throw insertError;
        
        return {
          subscriptionId: userId,
          period: { start: new Date(), end: new Date() },
          usage: {
            accounts: newData.accounts_count,
            transactions: newData.transactions_count,
            budgets: newData.budgets_count,
            goals: newData.goals_count,
            storage: 0
          },
          percentageUsed: {
            accounts: 0,
            transactions: 0,
            budgets: 0,
            goals: 0,
            storage: 0
          }
        };
      }

      return {
        subscriptionId: userId,
        period: { start: new Date(), end: new Date() },
        usage: {
          accounts: data.accounts_count,
          transactions: data.transactions_count,
          budgets: data.budgets_count,
          goals: data.goals_count,
          storage: 0
        },
        percentageUsed: {
          accounts: 0,
            transactions: 0,
            budgets: 0,
            goals: 0,
            storage: 0
          }
        };
    } catch (error) {
      this.logger.error('Error getting subscription usage', error as Error);
      throw error;
    }
  }

  /**
   * Update subscription usage
   */
  static async updateSubscriptionUsage(
    userId: string,
    usage: Partial<Omit<SubscriptionUsage, 'lastCalculated'>>
  ): Promise<void> {
    try {
      const updateData: Partial<SubscriptionUsageRow> & { last_calculated: string } = {
        last_calculated: new Date().toISOString()
      };

      if (usage.usage?.accounts !== undefined) updateData.accounts_count = usage.usage.accounts;
      if (usage.usage?.transactions !== undefined) updateData.transactions_count = usage.usage.transactions;
      if (usage.usage?.budgets !== undefined) updateData.budgets_count = usage.usage.budgets;
      if (usage.usage?.goals !== undefined) updateData.goals_count = usage.usage.goals;

      const { error } = await supabase!
        .from('subscription_usage')
        .upsert({
          user_id: userId,
          ...updateData
        }, {
          onConflict: 'user_id'
        });

      if (error) throw error;
    } catch (error) {
      this.logger.error('Error updating subscription usage', error as Error);
      throw error;
    }
  }

  /**
   * Refresh usage counts from actual data
   */
  static async refreshUsageCounts(userId: string): Promise<void> {
    try {
      // Call the database function to update usage counts
      const { error } = await supabase!.rpc('update_usage_counts', {
        p_user_id: userId
      });

      if (error) {
        // Log but don't throw - usage counts are non-critical
        // RLS policies may not be configured yet
        this.logger.warn('Unable to refresh usage counts (non-critical)', {
          code: error.code,
          message: error.message
        });
        return;
      }
    } catch (error) {
      // Catch and log, but don't throw - usage counts are non-critical
      this.logger.warn('Error refreshing usage counts (non-critical)', error as Error);
    }
  }

  /**
   * Check if user has access to a feature
   */
  static async hasFeatureAccess(userId: string, feature: string): Promise<boolean> {
    try {
      const { data, error } = await supabase!.rpc('has_feature_access', {
        p_user_id: userId,
        p_feature: feature
      });

      if (error) throw error;
      return data;
    } catch (error) {
      this.logger.error('Error checking feature access', error as Error);
      // Default to false for safety
      return false;
    }
  }

  /**
   * Get payment methods for a user
   */
  static async getPaymentMethods(userId: string): Promise<PaymentMethod[]> {
    try {
      const { data, error } = await supabase!
        .from('payment_methods')
        .select('*')
        .eq('user_id', userId)
        .order('created_at', { ascending: false });

      if (error) throw error;

      return (data || []).map(pm => ({
        id: pm.stripe_payment_method_id,
        type: 'card' as const,
        last4: pm.last4,
        brand: pm.brand,
        expiryMonth: pm.expiry_month,
        expiryYear: pm.expiry_year,
        isDefault: pm.is_default
      }));
    } catch (error) {
      this.logger.error('Error getting payment methods', error as Error);
      throw error;
    }
  }

  /**
   * Add payment method
   */
  static async addPaymentMethod(
    userId: string,
    paymentMethod: Omit<PaymentMethod, 'isDefault'>
  ): Promise<void> {
    try {
      const { error } = await supabase!
        .from('payment_methods')
        .insert({
          user_id: userId,
          stripe_payment_method_id: paymentMethod.id,
          last4: paymentMethod.last4,
          brand: paymentMethod.brand,
          expiry_month: paymentMethod.expiryMonth,
          expiry_year: paymentMethod.expiryYear,
          is_default: false
        });

      if (error) throw error;
    } catch (error) {
      this.logger.error('Error adding payment method', error as Error);
      throw error;
    }
  }

  /**
   * Set default payment method
   */
  static async setDefaultPaymentMethod(userId: string, paymentMethodId: string): Promise<void> {
    try {
      // First, unset all as default
      await supabase!
        .from('payment_methods')
        .update({ is_default: false })
        .eq('user_id', userId);

      // Then set the specified one as default
      const { error } = await supabase!
        .from('payment_methods')
        .update({ is_default: true })
        .eq('user_id', userId)
        .eq('stripe_payment_method_id', paymentMethodId);

      if (error) throw error;
    } catch (error) {
      this.logger.error('Error setting default payment method', error as Error);
      throw error;
    }
  }

  /**
   * Remove payment method
   */
  static async removePaymentMethod(userId: string, paymentMethodId: string): Promise<void> {
    try {
      const { error } = await supabase!
        .from('payment_methods')
        .delete()
        .eq('user_id', userId)
        .eq('stripe_payment_method_id', paymentMethodId);

      if (error) throw error;
    } catch (error) {
      this.logger.error('Error removing payment method', error as Error);
      throw error;
    }
  }

  /**
   * Get invoices for a user
   */
  static async getInvoices(userId: string): Promise<Invoice[]> {
    try {
      const { data, error } = await supabase!
        .from('invoices')
        .select('*')
        .eq('user_id', userId)
        .order('created_at', { ascending: false });

      if (error) throw error;

      return (data || []).map(invoice => {
        const amountDecimal = toDecimal(invoice.amount ?? 0);

        return {
          id: invoice.stripe_invoice_id,
          amount: toStorageNumber(amountDecimal),
          currency: invoice.currency,
          status: invoice.status,
          paidAt: invoice.paid_at ? new Date(invoice.paid_at) : undefined,
          dueDate: invoice.due_date ? new Date(invoice.due_date) : undefined,
          invoiceUrl: invoice.invoice_url,
          invoicePdf: invoice.invoice_pdf,
          description: invoice.description,
          createdAt: new Date(invoice.created_at)
        };
      });
    } catch (error) {
      this.logger.error('Error getting invoices', error as Error);
      throw error;
    }
  }

  /**
   * Add invoice
   */
  static async addInvoice(userId: string, invoice: Omit<Invoice, 'createdAt'>): Promise<void> {
    try {
      const { error } = await supabase!
        .from('invoices')
        .insert({
          user_id: userId,
          stripe_invoice_id: invoice.id,
          amount: invoice.amount,
          currency: invoice.currency,
          status: invoice.status,
          paid_at: invoice.paidAt?.toISOString(),
          due_date: invoice.dueDate?.toISOString(),
          invoice_url: invoice.invoiceUrl,
          invoice_pdf: invoice.invoicePdf,
          description: invoice.description
        });

      if (error) throw error;
    } catch (error) {
      this.logger.error('Error adding invoice', error as Error);
      throw error;
    }
  }

  /**
   * Create user profile (for new users)
   */
  static async createUserProfile(clerkUserId: string, email: string, fullName?: string): Promise<void> {
    // Double-checked locking pattern to prevent race conditions
    let lockPromise = this.profileCreationLocks.get(clerkUserId);

    if (!lockPromise) {
      // Create new lock promise
      lockPromise = this.executeProfileCreation(clerkUserId, email, fullName);

      // Set it in the map immediately (atomic operation in JS single-threaded environment)
      this.profileCreationLocks.set(clerkUserId, lockPromise);

      // Clean up after completion
      lockPromise.finally(() => {
        this.profileCreationLocks.delete(clerkUserId);
      });
    }

    // Wait for the lock to complete (either we created it, or we're waiting for existing one)
    await lockPromise;
  }

  /**
   * Internal method to execute profile creation
   */
  private static async executeProfileCreation(
    clerkUserId: string,
    email: string,
    fullName?: string
  ): Promise<void> {
    try {
      // Check if user already exists by Clerk ID
      const existingByClerkId = await this.getUserProfile(clerkUserId);
      if (existingByClerkId) {
        this.logger.info('User profile already exists (by Clerk ID), skipping creation', { clerkUserId });
        return;
      }

      // Also check if email already exists (handles Clerk user recreation/reset scenarios)
      const { data: existingByEmail } = await supabase!
        .from('user_profiles')
        .select('*')
        .eq('email', email)
        .maybeSingle<SupabaseUserProfile>();

      if (existingByEmail) {
        this.logger.info('Email already exists, updating with new Clerk ID', {
          oldClerkId: existingByEmail.clerk_user_id,
          newClerkId: clerkUserId,
          email
        });

        // Update existing profile with new Clerk ID (handles Clerk dev resets)
        await supabase!
          .from('user_profiles')
          .update({ clerk_user_id: clerkUserId, full_name: fullName })
          .eq('id', existingByEmail.id);

        return;
      }

      this.logger.info('Creating new user profile', { clerkUserId, email });

      // Simple insert - any conflicts are caught and ignored below
      const { error } = await supabase!
        .from('user_profiles')
        .insert({
          clerk_user_id: clerkUserId,
          email: email,
          full_name: fullName,
          subscription_tier: 'free',
          subscription_status: 'active'
        });

      if (error) {
        this.logger.warn('Insert returned error', { code: error.code, message: error.message });
      }

      // Silently ignore duplicate constraint violations (23505)
      // This handles race conditions when multiple contexts initialize simultaneously
      if (error && error.code !== '23505') {
        this.logger.error('Error creating user profile', error as Error);
        throw error;
      } else if (error) {
        this.logger.info('Ignoring duplicate constraint violation (user already exists)', { code: error.code });
      } else {
        this.logger.info('User profile created successfully', { clerkUserId });
      }
    } catch (error) {
      // Catch any errors that weren't caught above
      const dbError = error as { code?: string };
      if (dbError?.code !== '23505') {
        this.logger.error('Unexpected error in createUserProfile', error as Error);
      }
      // Don't throw - this method must be idempotent
    }
  }

  /**
   * Get user profile by Clerk ID
   */
  static async getUserProfile(clerkUserId: string): Promise<SupabaseUserProfile | null> {
    try {
      const { data, error } = await supabase!
        .from('user_profiles')
        .select('*')
        .eq('clerk_user_id', clerkUserId)
        .maybeSingle<SupabaseUserProfile>();

      // maybeSingle() returns null if no rows found (doesn't throw)
      if (error) {
        this.logger.error('Error getting user profile', error as Error);
        throw error;
      }

      return data ?? null;
    } catch (error) {
      this.logger.error('Error getting user profile', error as Error);
      throw error;
    }
  }
}

export default SupabaseSubscriptionService;
