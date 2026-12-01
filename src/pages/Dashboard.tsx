import { useState, Suspense } from 'react';
import { isDemoMode } from '../utils/demoData';
import { lazyWithRecovery } from '../utils/lazyWithRecovery';
import { usePreferences } from '../contexts/PreferencesContext';
import { useApp } from '../contexts/AppContextSupabase';
import PageWrapper from '../components/PageWrapper';
import { WholePoundsScope } from '../contexts/WholePoundsContext';
import { SkeletonCard } from '../components/loading/Skeleton';
import LazyErrorBoundary from '../components/LazyErrorBoundary';
import PageTip from '../components/PageTip';

// Lazy load only modals and heavy features for better performance
//
// Retired 2026-08-07: TestDataWarningModal. It fired off a `hasTestData` flag
// that nothing could keep true to reality, and its "Clear & Start Fresh" button
// only emptied React state — on a cloud login every row came back on the next
// load, so the offer was one the app could not keep.
const OnboardingModal = lazyWithRecovery(() => import('../components/OnboardingModal'));
const ImprovedDashboard = lazyWithRecovery(() => import('../components/dashboard/ImprovedDashboard').then(module => ({ default: module.ImprovedDashboard })));


export default function Dashboard() {
  const { setCurrency } = usePreferences();
  const { accounts, isLoading } = useApp();
  const [onboardingDone, setOnboardingDone] = useState(
    () => localStorage.getItem('onboardingCompleted') !== null
  );

  // Retired 2026-08-10: the Supabase "connection check".
  //
  // It was the last direct Postgres client in a React page, and it was not a
  // read at all — it selected one id out of `user_profiles`, put the result in
  // a state variable named `_supabaseConnected` that NOTHING read, and
  // re-rendered the dashboard to store it. It re-ran on every change of user,
  // account count and onboarding flag, so every account added fired another
  // query whose answer was discarded. Its own comment said the migration it was
  // watching for "happens automatically in AppContextSupabase", which is true:
  // the boot prepares categories and runs the id migration through the seam,
  // and it is the seam that reports a store it cannot reach.
  //
  // Nothing observable goes with it — an unread state variable has no screen —
  // so there is no capability to route this through. It is deleted rather than
  // ported, and with it go this page's imports of the database client, the auth
  // context and the app context, none of which it used for anything else.

  // Check if onboarding should be shown.
  //
  // The second half of this used to be `!firstName` — a person who had typed a
  // name into Settings was taken to have started. That was a proxy from when
  // onboarding asked for the name, and it outlived both the question and the
  // Settings field. An EMPTY LEDGER is the real thing being asked about, and
  // it cannot go stale: someone with accounts has plainly begun, whether or
  // not they ever dismissed this modal.
  //
  // It is worked out on every render and waits for the ledger to load. It used
  // to be latched by an effect, which asked while the ledger was still loading:
  // every ledger is empty then, so the modal opened over a full one and stayed.
  // The public demo showed it (1 Dec): a visitor's first sight of ten years of
  // sample data was a dialog asking which currency to start in. A signed-in
  // person on a new browser met the same thing.
  //
  // Never in the demo, even over a ledger the visitor emptied: finishing it
  // writes to the browser's own storage, which a demo leaves as it found it.
  const showOnboarding = !onboardingDone && !isLoading && accounts.length === 0 && !isDemoMode();

  // Handle onboarding completion
  const handleOnboardingComplete = (currency: string) => {
    setCurrency(currency);
    localStorage.setItem('onboardingCompleted', 'true');
    setOnboardingDone(true);
  };

  return (
    <PageWrapper title="Dashboard">
      {/* Render the consolidated dashboard — inside its whole-pounds scope,
          so every widget's useCurrencyDecimal follows the page's checkbox
          (owner, 19 Aug: page-specific decimal display). */}
      <WholePoundsScope page="dashboard">
        <LazyErrorBoundary componentName="Dashboard">
          <Suspense fallback={<SkeletonCard className="h-96" />}>
            <ImprovedDashboard />
          </Suspense>
        </LazyErrorBoundary>
      </WholePoundsScope>

      {/* id bumped from `dashboard-welcome`: the old copy promised a recent
          activity list that no longer exists, so anyone who dismissed it needs
          to see the corrected version once. */}
      <PageTip
        id="dashboard-welcome-2"
        title="What's on your dashboard"
        description="Net worth first, then income and expenses over whichever period you choose, the reports you pin here, your key accounts and how the budgets are going. Income, expenses and the account cards all open the transactions behind them."
      />

      {/* Onboarding Modal */}
      <LazyErrorBoundary componentName="Onboarding">
        <Suspense fallback={null}>
          <OnboardingModal
            isOpen={showOnboarding}
            onComplete={handleOnboardingComplete}
          />
        </Suspense>
      </LazyErrorBoundary>
    </PageWrapper>
  );
}