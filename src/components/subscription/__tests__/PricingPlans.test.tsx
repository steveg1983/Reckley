import React from 'react';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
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

  it('promises no yearly price or free trial that checkout does not charge or create', () => {
    render(<PricingPlans currentTier="free" onSelectPlan={vi.fn()} />);

    expect(screen.queryByRole('button', { name: /Yearly/ })).not.toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/trial/i);
  });
});
