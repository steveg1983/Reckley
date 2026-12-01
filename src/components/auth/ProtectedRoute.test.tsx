import React from 'react';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { render, screen } from '@testing-library/react';
import ProtectedRoute, { isAuthBypassRuntimeAllowed } from './ProtectedRoute';

const { mockAuthState, mockSubscriptionState } = vi.hoisted(() => ({
  mockAuthState: {
    isLoaded: true,
    isSignedIn: true
  },
  mockSubscriptionState: {
    tier: 'free' as 'free' | 'premium' | 'pro',
    isLoading: false
  }
}));

vi.mock('@clerk/clerk-react', () => ({
  useAuth: () => mockAuthState
}));

vi.mock('../../contexts/SubscriptionContext', () => ({
  useSubscription: () => ({
    tier: mockSubscriptionState.tier,
    isLoading: mockSubscriptionState.isLoading,
    subscription: { status: 'active' }
  })
}));

/** Prints the address the protected page ended up at. */
const Address = (): React.JSX.Element => {
  const location = useLocation();
  return <div data-testid="address">{`${location.pathname}${location.search}`}</div>;
};

const renderProtectedRoute = (initialPath: string, requirePremium = false) => {
  return render(
    <MemoryRouter initialEntries={[initialPath]}>
      <Routes>
        <Route
          path="/"
          element={<div>Public Home</div>}
        />
        <Route
          path="/settings/data"
          element={(
            <ProtectedRoute requirePremium={requirePremium}>
              <div>Protected Content</div>
              <Address />
            </ProtectedRoute>
          )}
        />
      </Routes>
    </MemoryRouter>
  );
};

describe('ProtectedRoute', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockAuthState.isLoaded = true;
    mockAuthState.isSignedIn = true;
    window.localStorage.removeItem('isTestMode');
    window.sessionStorage.clear();
    mockSubscriptionState.tier = 'free';
    mockSubscriptionState.isLoading = false;
  });

  it('renders protected content when user is signed in', () => {
    mockAuthState.isLoaded = true;
    mockAuthState.isSignedIn = true;

    renderProtectedRoute('/settings/data');

    expect(screen.getByText('Protected Content')).toBeInTheDocument();
  });

  it('redirects unauthenticated users to fallback route by default', () => {
    mockAuthState.isLoaded = true;
    mockAuthState.isSignedIn = false;

    renderProtectedRoute('/settings/data');

    expect(screen.getByText('Public Home')).toBeInTheDocument();
    expect(window.sessionStorage.getItem('redirectAfterLogin')).toBe('/settings/data');
  });

  it('allows test-mode bypass in test runtime when query flag is present', () => {
    mockAuthState.isLoaded = true;
    mockAuthState.isSignedIn = false;

    renderProtectedRoute('/settings/data?testMode=true');

    expect(screen.getByText('Protected Content')).toBeInTheDocument();
  });

  it('lets a signed-in free user through a route that does not require premium', () => {
    mockSubscriptionState.tier = 'free';

    renderProtectedRoute('/settings/data');

    expect(screen.getByText('Protected Content')).toBeInTheDocument();
  });

  it('actually enforces requirePremium instead of ignoring it', () => {
    mockSubscriptionState.tier = 'free';

    renderProtectedRoute('/settings/data', true);

    expect(screen.queryByText('Protected Content')).not.toBeInTheDocument();
  });

  it('admits a paid tier to a premium route', () => {
    mockSubscriptionState.tier = 'premium';

    renderProtectedRoute('/settings/data', true);

    expect(screen.getByText('Protected Content')).toBeInTheDocument();
  });

  it('does not paywall a demo session, which has no subscription to read', () => {
    mockAuthState.isSignedIn = false;
    mockSubscriptionState.tier = 'free';

    renderProtectedRoute('/settings/data?demo=true', true);

    expect(screen.getByText('Protected Content')).toBeInTheDocument();
  });

  it('lets a signed-out visitor into the demo, and keeps the flag on the address', () => {
    mockAuthState.isSignedIn = false;

    renderProtectedRoute('/settings/data?demo=true');

    expect(screen.getByText('Protected Content')).toBeInTheDocument();
    expect(screen.getByTestId('address')).toHaveTextContent('/settings/data?demo=true');
  });

  it('gives somebody with an account their own page, with the demo flag taken off', () => {
    // The demo is the signed-out app. A signed-in address that says "demo"
    // would put a sample banner over a real ledger, and a memory store under
    // a real session.
    mockAuthState.isSignedIn = true;

    renderProtectedRoute('/settings/data?demo=true&tab=backups');

    expect(screen.getByText('Protected Content')).toBeInTheDocument();
    expect(screen.getByTestId('address')).toHaveTextContent('/settings/data?tab=backups');
    expect(screen.getByTestId('address')).not.toHaveTextContent('demo');
  });

  it('shows a demo nothing until Clerk has said whether this is a visitor or a customer', () => {
    mockAuthState.isLoaded = false;
    mockAuthState.isSignedIn = false;

    renderProtectedRoute('/settings/data?demo=true');

    expect(screen.queryByText('Protected Content')).not.toBeInTheDocument();
    expect(screen.queryByText('Public Home')).not.toBeInTheDocument();
  });
});

describe('isAuthBypassRuntimeAllowed', () => {
  it('returns false for production env', () => {
    expect(isAuthBypassRuntimeAllowed({ PROD: true, MODE: 'production', DEV: false })).toBe(false);
  });

  it('returns true for development env', () => {
    expect(isAuthBypassRuntimeAllowed({ PROD: false, MODE: 'development', DEV: true })).toBe(true);
  });

  it('returns true for test env', () => {
    expect(isAuthBypassRuntimeAllowed({ PROD: false, MODE: 'test', DEV: false })).toBe(true);
  });
});
