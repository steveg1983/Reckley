import React from 'react';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import PricingPlans from '../PricingPlans';
import { formatCurrency as formatCurrencyDecimal } from '../../../utils/currency-decimal';

vi.mock('../../../services/stripeService', () => ({
  __esModule: true,
  default: {
    getSubscriptionPlans: vi.fn(() => ([
      {
        id: 'free',
        name: 'No plan',
        tier: 'free',
        description: 'An account without a subscription',
        price: 0,
        currency: 'usd',
        interval: 'month',
        features: [],
        accounts: -1,
        transactions: -1,
        budgets: -1,
        goals: -1,
        advancedReports: false,
        csvExport: false,
        apiAccess: false,
        prioritySupport: false,
      },
      {
        id: 'premium',
        name: 'Premium',
        tier: 'premium',
        description: 'Advanced features',
        price: 7.99,
        yearlyPrice: 79,
        currency: 'usd',
        interval: 'month',
        features: [],
        accounts: -1,
        transactions: -1,
        budgets: -1,
        goals: -1,
        advancedReports: true,
        csvExport: true,
        apiAccess: false,
        prioritySupport: false,
        isPopular: true,
      },
    ])),
    isUpgrade: vi.fn(() => true),
    formatPrice: vi.fn(),
  },
}));

vi.mock('../../../hooks/useCurrencyDecimal', () => ({
  useCurrencyDecimal: () => ({
    displayCurrency: 'USD',
    formatCurrency: (value: any, currency: string = 'USD') =>
      formatCurrencyDecimal(
        typeof value === 'number'
          ? value
          : typeof value?.toNumber === 'function'
            ? value.toNumber()
            : Number(value),
        currency.toUpperCase()
      ),
  }),
}));

describe('PricingPlans', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('formats monthly pricing with Decimal helpers', () => {
    render(<PricingPlans currentTier="free" onSelectPlan={vi.fn()} />);

    expect(
      screen.getByText((content) => content.includes('$7.99'))
    ).toBeInTheDocument();
    expect(
      screen.getByText((content) => content.includes('/month'))
    ).toBeInTheDocument();
  });

  it('never offers the no-plan state as a plan', () => {
    render(<PricingPlans currentTier="free" onSelectPlan={vi.fn()} />);

    expect(screen.queryByText('No plan')).not.toBeInTheDocument();
  });

  it("shows the plan's own yearly price, and the saving as arithmetic on the two", () => {
    render(<PricingPlans currentTier="free" onSelectPlan={vi.fn()} />);

    fireEvent.click(screen.getByRole('button', { name: 'Yearly' }));

    expect(screen.getByText((content) => content.includes('$79.00'))).toBeInTheDocument();
    expect(screen.getByText((content) => content.includes('/year'))).toBeInTheDocument();
    // 7.99 x 12 = 95.88; less 79 is 16.88.
    expect(screen.getByText(/Saves \$16\.88 a year/)).toBeInTheDocument();
  });

  it('hands checkout the interval that is showing', async () => {
    const onSelectPlan = vi.fn();
    render(<PricingPlans currentTier="free" onSelectPlan={onSelectPlan} />);

    fireEvent.click(screen.getByRole('button', { name: 'Yearly' }));
    fireEvent.click(screen.getByRole('button', { name: /Choose Premium/ }));

    await waitFor(() => expect(onSelectPlan).toHaveBeenCalledTimes(1));
    expect(onSelectPlan.mock.calls[0][1]).toBe('year');
  });

  it('a complimentary plan is offered nothing to change to', () => {
    // The owner's own screen, 29 Nov 2026: complimentary Pro, with a "Change
    // Plan" button on Premium that would have started a payment. The catalogue
    // here holds Premium alone, so it is the plan NOT held.
    render(<PricingPlans currentTier="pro" onSelectPlan={vi.fn()} complimentary />);

    expect(screen.getByRole('status')).toHaveTextContent(/complimentary/i);
    expect(screen.queryByRole('button', { name: /change plan|upgrade|choose|current plan/i })).not.toBeInTheDocument();
  });

  it('on the plan already held, "Current" stands alone', () => {
    render(<PricingPlans currentTier="premium" onSelectPlan={vi.fn()} complimentary />);

    expect(screen.getByRole('button', { name: 'Current Plan' })).toBeDisabled();
    // The recommendation pill collided with it, and said less.
    expect(screen.queryByText('Recommended')).not.toBeInTheDocument();
  });

  it('says nothing about a trial to an account that is not in one', () => {
    render(<PricingPlans currentTier="free" onSelectPlan={vi.fn()} />);

    expect(document.body.textContent).not.toMatch(/trial/i);
  });

  it('tells an account in its trial how long is left', () => {
    render(<PricingPlans currentTier="free" onSelectPlan={vi.fn()} trialDaysLeft={12} />);

    expect(screen.getByRole('status')).toHaveTextContent('Your free trial has 12 days left');
  });
});
