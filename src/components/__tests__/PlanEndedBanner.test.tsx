import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import PlanEndedBanner from '../PlanEndedBanner';

/**
 * AN ACCOUNT WITH NO PLAN IS READ-ONLY (owner, 30 Nov 2026), and this strip is
 * what tells it so before a save is refused. It may only ever be drawn for a
 * plan KNOWN to be none: telling a paying customer their plan had ended
 * because a request was slow is the one thing it must not do.
 */

const state = vi.hoisted(() => ({ holdsPlan: null as boolean | null }));

vi.mock('../../hooks/useHoldsPro', () => ({
  useHoldsPlan: () => state.holdsPlan,
}));

const BANNER_HEIGHT_VAR = '--wt-demo-banner-height';

describe('PlanEndedBanner', () => {
  beforeEach(() => {
    state.holdsPlan = null;
    document.documentElement.style.removeProperty(BANNER_HEIGHT_VAR);
  });

  afterEach(() => {
    cleanup();
  });

  it('draws nothing while the plan is not known', () => {
    state.holdsPlan = null;
    const { container } = render(<PlanEndedBanner />);

    expect(container).toBeEmptyDOMElement();
    expect(document.documentElement.style.getPropertyValue(BANNER_HEIGHT_VAR)).toBe('');
  });

  it('draws nothing for an account that holds a plan', () => {
    state.holdsPlan = true;
    const { container } = render(<PlanEndedBanner />);

    expect(container).toBeEmptyDOMElement();
  });

  it('says the consequence, that nothing is lost, and the way out', () => {
    state.holdsPlan = false;
    render(<PlanEndedBanner />);

    const banner = screen.getByRole('status');
    expect(banner).toHaveTextContent(/read-only/);
    expect(banner).toHaveTextContent(/read and exported/);
    expect(banner).toHaveTextContent(/nothing has been deleted/);
    expect(screen.getByRole('link', { name: 'Choose a plan' })).toHaveAttribute('href', '/subscription');
  });

  it('inside the iPhone app it says the consequence and offers no plan', () => {
    state.holdsPlan = false;
    window.Capacitor = { isNativePlatform: () => true };
    try {
      render(<PlanEndedBanner />);

      expect(screen.getByRole('status')).toHaveTextContent(/read-only/);
      expect(screen.queryByRole('link')).not.toBeInTheDocument();
    } finally {
      delete window.Capacitor;
    }
  });

  it('reserves its own height above the header, and gives it back when it goes', () => {
    state.holdsPlan = false;
    const { unmount } = render(<PlanEndedBanner />);

    // The layout offsets by this variable; present means the headers moved.
    expect(document.documentElement.style.getPropertyValue(BANNER_HEIGHT_VAR)).not.toBe('');

    unmount();
    expect(document.documentElement.style.getPropertyValue(BANNER_HEIGHT_VAR)).toBe('');
  });
});
