import { useAuth } from '@clerk/clerk-react';
import { Navigate, useLocation } from 'react-router-dom';
import { ReactNode, useEffect } from 'react';
import { Skeleton } from '../loading/Skeleton';
import { PremiumGate } from './PremiumGate';
import {
  isAuthBypassRuntimeAllowed as isAuthBypassRuntimeAllowedFromRuntimeMode,
  isDemoSession
} from '../../utils/runtimeMode';

export interface ProtectedRouteProps {
  children: ReactNode;
  /** Additionally require a paid tier. Enforced by PremiumGate. */
  requirePremium?: boolean;
  fallbackPath?: string;
}

// eslint-disable-next-line react-refresh/only-export-components -- Utility function closely related to ProtectedRoute component
export const isAuthBypassRuntimeAllowed = isAuthBypassRuntimeAllowedFromRuntimeMode;

const AuthPlaceholder = (): React.ReactElement => (
  <div className="min-h-screen bg-gray-50 dark:bg-gray-900 flex items-center justify-center">
    <div className="text-center">
      <Skeleton className="w-32 h-32 rounded-full mx-auto mb-4" />
      <Skeleton className="w-48 h-6 mx-auto mb-2" />
      <Skeleton className="w-64 h-4 mx-auto" />
    </div>
  </div>
);

/** Go to an address of this app by loading it, which starts the page again. */
function LeaveByPageLoad({ to }: { to: string }): React.ReactElement {
  useEffect(() => {
    window.location.replace(to);
  }, [to]);
  return <AuthPlaceholder />;
}

const ProtectedRoute = ({
  children,
  requirePremium = false,
  fallbackPath = '/'
}: ProtectedRouteProps): React.ReactElement | null => {
  const { isLoaded, isSignedIn } = useAuth();
  const location = useLocation();
  const queryParams = new URLSearchParams(location.search);

  const bypassAllowed = isAuthBypassRuntimeAllowed(import.meta.env);
  const queryTestModeEnabled = queryParams.get('testMode') === 'true';
  const localStorageTestModeEnabled = typeof window !== 'undefined' &&
    window.localStorage.getItem('isTestMode') === 'true';
  const isTestMode = bypassAllowed && (queryTestModeEnabled || localStorageTestModeEnabled);

  // The public demo: allowed in every build, and it is the SIGNED-OUT app (see
  // utils/runtimeMode). So the flag means something only for a visitor with no
  // session, and Clerk has to have answered before that is known.
  //
  // Asked of the page, not of the address: a page that began as a demo stays
  // one whatever a link inside the app does to the query string
  // (utils/runtimeMode, isDemoSession).
  const demoRequested = isDemoSession();

  // Show loading state while Clerk is initializing (skip in test mode). A demo
  // waits too: until Clerk answers there is no telling a visitor from a
  // customer, and painting a sample ledger at somebody with a real one, even
  // for a moment, is the wrong first frame.
  if (!isLoaded && !isTestMode) {
    return <AuthPlaceholder />;
  }

  // Somebody with an account asked for the demo. They get their own ledger at
  // the same page, with the flag taken off the address: the demo's store is
  // memory and theirs is their account, and one page must not sit between the
  // two. Nothing was seeded for them (editions/cloud/session seeds only a
  // signed-out boot). By a page load, because that is the only thing that
  // ends a demo.
  if (isSignedIn && demoRequested && !isTestMode) {
    queryParams.delete('demo');
    const rest = queryParams.toString();
    return <LeaveByPageLoad to={`${location.pathname}${rest ? `?${rest}` : ''}${location.hash}`} />;
  }

  const isDemoMode = demoRequested && !isSignedIn;

  // Redirect to home if not signed in (unless in test mode or demo mode)
  if (!isSignedIn && !isTestMode && !isDemoMode) {
    // Store the attempted location for redirect after login
    sessionStorage.setItem('redirectAfterLogin', location.pathname);
    return <Navigate to={fallbackPath} replace />;
  }

  // Demo/test sessions have no signed-in user and therefore no subscription, so
  // gating them would show the paywall instead of the app. The test flag is
  // refused in production builds by isAuthBypassRuntimeAllowed; the demo is
  // open there on purpose, and what it shows is a sample that lives in memory.
  if (requirePremium && !isTestMode && !isDemoMode) {
    return <PremiumGate>{children}</PremiumGate>;
  }

  return <>{children}</>;
};

export default ProtectedRoute;
export { ProtectedRoute };
