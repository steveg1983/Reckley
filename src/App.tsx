import { Suspense, useEffect } from 'react';
import { BrowserRouter as Router, Routes, Route, Navigate, useLocation } from 'react-router-dom';
import ErrorBoundary from './components/ErrorBoundary';
import { SentryErrorBoundary } from './lib/sentry';
import { ErrorFallback } from './components/ErrorFallback';
import { CombinedProvider } from './contexts/CombinedProvider';
// Use Supabase-enabled AppContext if configured
import { AppProvider } from './contexts/AppContextSupabase';
import { NotificationProvider } from './contexts/NotificationContext';
import { ThemeProvider } from './design-system';
// ReduxMigrationWrapper removed - app now "just works" without migration prompts
import { SupabaseDataLoader } from './components/SupabaseDataLoader';
import { AuthProvider } from './contexts/AuthContext';
import { SubscriptionProvider } from './contexts/SubscriptionContext';
import { ToastProvider } from './contexts/ToastContext';
import { ActivityLoggerProvider } from './components/ActivityLoggerProvider';
import Layout from './components/Layout';
import { SessionGuard } from '@service';
import PageLoader from './components/PageLoader';
import DemoEntry from './pages/DemoEntry';
import ScrollResetOnNavigate from './components/ScrollResetOnNavigate';
// NOTE: performanceService is dynamically imported in the startup effect
// below — a static import would pull it (and its dependency graph) into the
// main chunk for code that only runs after first paint.
import { lazyWithPreload, preloadWhenIdle } from './utils/lazyWithPreload';
import { initSafariCompat } from './utils/safariCompat';
import { initClerkSafariCompat } from './utils/clerkSafarifix';
import { ProtectedSuspense } from './components/auth/ProtectedSuspense';
import SafariWarning from './components/SafariWarning';
import ConsentBanner from './components/ConsentBanner';
import { isDemoMode } from './utils/demoData';
import { isMnyLocalImportRequested, loadMnyLocalSeed } from './utils/mnyLocalImport';
import { DebugErrorBoundary } from './components/DebugErrorBoundary';
// Eager, and deliberately: it is four lines of routing decision, and a lazy
// chunk that fails to load would turn a legacy bookmark into a blank page —
// the exact failure a redirect exists to prevent.
import LegacyTransactionsRedirect from './components/LegacyTransactionsRedirect';
// The only page imported eagerly. It is tiny, and lazy-loading it would give it
// a failure mode of its own — a chunk that will not load renders nothing, which
// is the blank page this page exists to replace.
import NotFound from './pages/NotFound';

// Lazy load all pages for code splitting with preload support
// Using webpack magic comments for better chunk naming and preloading hints
const Login = lazyWithPreload(() => import(/* webpackChunkName: "login" */ './pages/Login'));
const BankingCallback = lazyWithPreload(() => import(/* webpackChunkName: "banking-callback" */ './pages/BankingCallback'));
const Welcome = lazyWithPreload(() => import(/* webpackChunkName: "welcome" */ './pages/Welcome'));
const Dashboard = lazyWithPreload(() => import(/* webpackChunkName: "dashboard", webpackPreload: true */ './pages/Dashboard'));
const Accounts = lazyWithPreload(() => import(/* webpackChunkName: "accounts", webpackPreload: true */ './pages/Accounts'));
const Find = lazyWithPreload(() => import(/* webpackChunkName: "find" */ './pages/Find'));
const Reconciliation = lazyWithPreload(() => import(/* webpackChunkName: "reconciliation" */ './pages/Reconciliation'));
const Categorisation = lazyWithPreload(() => import(/* webpackChunkName: "categorisation" */ './pages/Categorisation'));
const TransferLinks = lazyWithPreload(() => import(/* webpackChunkName: "transfer-links" */ './pages/TransferLinks'));
const Trash = lazyWithPreload(() => import(/* webpackChunkName: "trash" */ './pages/Trash'));
const PastImports = lazyWithPreload(() => import(/* webpackChunkName: "past-imports" */ './pages/PastImports'));
const Investments = lazyWithPreload(() => import(/* webpackChunkName: "investments" */ './pages/Investments'));
const Budget = lazyWithPreload(() => import(/* webpackChunkName: "budget", webpackPreload: true */ './pages/Budget'));
const Calendar = lazyWithPreload(() => import(/* webpackChunkName: "calendar" */ './pages/Calendar'));
const RecurringPayments = lazyWithPreload(() => import(/* webpackChunkName: "recurring-payments" */ './pages/RecurringPayments'));
const Forecast = lazyWithPreload(() => import(/* webpackChunkName: "forecast" */ './pages/Forecast'));
const ReportsHub = lazyWithPreload(() => import(/* webpackChunkName: "reports-hub" */ './pages/ReportsHub'));
const CustomReports = lazyWithPreload(() => import(/* webpackChunkName: "custom-reports" */ './pages/CustomReports'));
const SettingsPage = lazyWithPreload(() => import(/* webpackChunkName: "settings" */ './pages/Settings'));
const AppSettings = lazyWithPreload(() => import(/* webpackChunkName: "app-settings" */ './pages/settings/AppSettings'));
const DataManagement = lazyWithPreload(() => import(/* webpackChunkName: "data-management" */ './pages/settings/DataManagement'));
const Duplicates = lazyWithPreload(() => import(/* webpackChunkName: "duplicates" */ './pages/settings/Duplicates'));
const Categories = lazyWithPreload(() => import(/* webpackChunkName: "categories" */ './pages/settings/Categories'));
const Tags = lazyWithPreload(() => import(/* webpackChunkName: "tags" */ './pages/settings/Tags'));
const PayeeCleanup = lazyWithPreload(() => import(/* webpackChunkName: "payee-cleanup" */ './pages/settings/PayeeCleanup'));
const SecuritySettings = lazyWithPreload(() => import(/* webpackChunkName: "security-settings" */ './pages/settings/SecuritySettings'));
const AuditLogs = lazyWithPreload(() => import(/* webpackChunkName: "audit-logs" */ './pages/settings/AuditLogs'));
const AccountTransactions = lazyWithPreload(() => import(/* webpackChunkName: "account-transactions" */ './pages/AccountTransactions'));
const FinancialSummaries = lazyWithPreload(() => import(/* webpackChunkName: "financial-summaries" */ './pages/FinancialSummaries'));
const ExportManager = lazyWithPreload(() => import(/* webpackChunkName: "export-manager" */ './pages/ExportManager'));
const EnhancedImport = lazyWithPreload(() => import(/* webpackChunkName: "enhanced-import" */ './pages/EnhancedImport'));
const Documents = lazyWithPreload(() => import(/* webpackChunkName: "documents" */ './pages/Documents'));
const OpenBanking = lazyWithPreload(() => import(/* webpackChunkName: "open-banking" */ './pages/OpenBanking'));
const Subscription = lazyWithPreload(() => import(/* webpackChunkName: "subscription" */ './pages/Subscription'));
const MicrosoftMoney = lazyWithPreload(() => import(/* webpackChunkName: "microsoft-money" */ './pages/MicrosoftMoney'));
const WhatsNew = lazyWithPreload(() => import(/* webpackChunkName: "public-pages" */ './pages/WhatsNew'));
const Feedback = lazyWithPreload(() => import(/* webpackChunkName: "public-pages" */ './pages/Feedback'));
const FeedbackInbox = lazyWithPreload(() => import(/* webpackChunkName: "feedback-inbox" */ './pages/FeedbackInbox'));
const PrivacyPolicy = lazyWithPreload(() => import(/* webpackChunkName: "legal" */ './pages/legal/PrivacyPolicy'));
const TermsOfService = lazyWithPreload(() => import(/* webpackChunkName: "legal" */ './pages/legal/TermsOfService'));

/**
 * Legacy-route redirect that KEEPS the query string. A bare <Navigate>
 * drops ?demo=true / ?testMode, and losing those bounces a demo session to
 * the landing page mid-navigation.
 */
function RedirectWithSearch({ to }: { to: string }): React.JSX.Element {
  const location = useLocation();
  return <Navigate to={{ pathname: to, search: location.search }} replace />;
}

function App(): React.JSX.Element {
  useEffect(() => {
    // Initialize Safari compatibility fixes
    const initApp = async () => {
      // Check Safari compatibility first
      const safariCompat = await initSafariCompat();
      if (safariCompat.safari) {
        // Safari compatibility mode enabled

        // Apply Clerk-specific Safari fixes
        await initClerkSafariCompat();
        // Clerk Safari compatibility applied
      }
    };
    
    initApp();
    
    // DEV-ONLY: ?demo=true&mnyimport=local loads the local MS Money seed
    // instead of the demo sample data (a no-op in production builds).
    //
    // The demo SAMPLE data is no longer seeded here. This effect runs after
    // AppContext's — child effects go first — so seeding from here raced the
    // very load that consumes it. AppContext now awaits initializeDemoData()
    // before its first read, which is the only ordering that can be relied on.
    if (isDemoMode() && isMnyLocalImportRequested()) {
      void loadMnyLocalSeed();
    }
    
    // Simplified storage check - don't auto-clear
    // App starting with clean storage

    // Background services load lazily — none are needed for first paint.
    void import('./services/performanceService').then(({ performanceService }) => {
      performanceService.init();
    });

    // Retired 2026-08-07: automaticBackupService and its 'perform-backup'
    // service-worker listener. It snapshotted twelve localStorage keys the
    // Supabase app never writes, into IndexedDB on the same machine, encrypted
    // with a key it immediately discarded. Real backup/restore now lives in
    // services/backupService (Manage → Export, Settings → Data Management).

    // Preload commonly accessed routes when browser is idle. Find is not among
    // them: it is a small chunk reached deliberately (Ctrl/Cmd+K, the Accounts
    // menu, a Calendar day), not a page users land on by habit.
    preloadWhenIdle(Dashboard);
    preloadWhenIdle(Accounts);
    preloadWhenIdle(Budget);
  }, []);

  return (
    <DebugErrorBoundary>
      <ErrorBoundary>
        <SentryErrorBoundary fallback={(errorData) => <ErrorFallback error={errorData.error as Error} resetError={errorData.resetError} />} showDialog>
          <CombinedProvider>
          <ThemeProvider>
            <AppProvider>
              <AuthProvider>
                <SubscriptionProvider>
                  <ToastProvider>
                    <NotificationProvider>
                      <SupabaseDataLoader>
                            <ActivityLoggerProvider>
                              <Router>
                                {/* First child of the router, deliberately: it
                                    is what makes a new page open at its own
                                    heading instead of at the offset the last
                                    one was left at, and being first is what
                                    puts its reset ahead of every arrival scroll
                                    below it in the same commit. Outside
                                    <Routes> so the pages that have no Layout —
                                    login, the legal pages — are covered too. */}
                                <ScrollResetOnNavigate />
                                <SafariWarning />
                                <ConsentBanner />
                                {/* Renders nothing; signs a session out after a
                                    period of inactivity. Beside the router
                                    rather than inside a route, or its timer
                                    would restart on every navigation. Cloud
                                    only — see src/editions/service.ts. */}
                                <SessionGuard />
                        <Routes>
                        {/* Login route outside of Layout */}
                        <Route path="/login" element={
                          <Suspense fallback={<PageLoader />}>
                            <Login />
                          </Suspense>
                        } />
                        <Route path="/auth/callback" element={
                          <Suspense fallback={<PageLoader />}>
                            <BankingCallback />
                          </Suspense>
                        } />
                        {/* Reckley for Microsoft Money users: public, outside
                            Layout like the front door it is linked from. */}
                        <Route path="/microsoft-money" element={
                          <Suspense fallback={<PageLoader />}>
                            <MicrosoftMoney />
                          </Suspense>
                        } />
                        {/* The public demo's front door. It hands straight on
                            to the app, by a page load. */}
                        <Route path="/demo" element={<DemoEntry />} />
                        {/* What has changed, and a box to say what you think
                            of it: public, for a visitor, a demo and a signed-in
                            person alike (owner, 1 Dec 2026). */}
                        <Route path="/whats-new" element={
                          <Suspense fallback={<PageLoader />}>
                            <WhatsNew />
                          </Suspense>
                        } />
                        <Route path="/feedback" element={
                          <Suspense fallback={<PageLoader />}>
                            <Feedback />
                          </Suspense>
                        } />
                        {/* Public legal pages (no auth) */}
                        <Route path="/privacy" element={
                          <Suspense fallback={<PageLoader />}>
                            <PrivacyPolicy />
                          </Suspense>
                        } />
                        <Route path="/terms" element={
                          <Suspense fallback={<PageLoader />}>
                            <TermsOfService />
                          </Suspense>
                        } />
                        
                        {/* The signed-out front door, OUTSIDE Layout. It used
                            to render inside the app chrome, which put nine
                            controls — Dashboard, Accounts, Plan, Reports,
                            Manage, Settings, search, a bell, help — in front
                            of a visitor who could use none of them (design
                            handover 29 Aug, §5.1). A signed-out page carries
                            its own header: wordmark and Sign in, nothing else.
                            Signed-in arrivals are redirected by the page. */}
                        <Route path="/" element={
                          <Suspense fallback={<PageLoader />}>
                            <Welcome />
                          </Suspense>
                        } />

                        {/* Main app routes — a pathless layout route, so the
                            chrome wraps every app screen but not the front
                            door above. */}
                        <Route element={<Layout />}>
                          
                          {/* Protected routes - all financial data pages */}
                          <Route path="dashboard" element={
                            <ProtectedSuspense>
                              <Dashboard />
                            </ProtectedSuspense>
                          } />
                          <Route path="accounts" element={
                            <ProtectedSuspense>
                              <Accounts />
                            </ProtectedSuspense>
                          } />
                          <Route path="accounts/:accountId" element={
                            <ProtectedSuspense>
                              <AccountTransactions />
                            </ProtectedSuspense>
                          } />
                          {/* Find replaced the global transactions page: the
                              register is where transactions are worked on, and
                              a browsable copy of every account demanded that
                              every register feature be built twice. Find is the
                              one job that page really did — "where is that
                              transaction?" — and it answers it by sending you
                              to the row in its own register. */}
                          <Route path="find" element={
                            <ProtectedSuspense>
                              <Find />
                            </ProtectedSuspense>
                          } />
                          {/* Both retired addresses obey one rule; see
                              components/legacyTransactionsDestination. */}
                          <Route path="transactions" element={<LegacyTransactionsRedirect />} />
                          <Route path="transactions-comparison" element={<LegacyTransactionsRedirect />} />
                          <Route path="reconciliation" element={
                            <ProtectedSuspense>
                              <Reconciliation />
                            </ProtectedSuspense>
                          } />
                          <Route path="categorisation" element={
                            <ProtectedSuspense>
                              <Categorisation />
                            </ProtectedSuspense>
                          } />
                          <Route path="transfer-links" element={
                            <ProtectedSuspense>
                              <TransferLinks />
                            </ProtectedSuspense>
                          } />
                          <Route path="investments" element={
                            <ProtectedSuspense>
                              <Investments />
                            </ProtectedSuspense>
                          } />
                          <Route path="budget" element={
                            <ProtectedSuspense>
                              <Budget />
                            </ProtectedSuspense>
                          } />
                          <Route path="calendar" element={
                            <ProtectedSuspense>
                              <Calendar />
                            </ProtectedSuspense>
                          } />
                          <Route path="recurring-payments" element={
                            <ProtectedSuspense>
                              <RecurringPayments />
                            </ProtectedSuspense>
                          } />
                          {/* Its old gallery address — bookmarks and pinned
                              links keep working after the move under Plan. */}
                          <Route path="reports/recurring-commitments" element={<RedirectWithSearch to="/recurring-payments" />} />
                          <Route path="forecast" element={
                            <ProtectedSuspense>
                              <Forecast />
                            </ProtectedSuspense>
                          } />
                          <Route path="reports" element={
                            <ProtectedSuspense>
                              <ReportsHub />
                            </ProtectedSuspense>
                          } />
                          {/* Each report in the gallery has its own URL, so it
                              can be bookmarked and pinned to the Dashboard. */}
                          <Route path="reports/:reportId" element={
                            <ProtectedSuspense>
                              <ReportsHub />
                            </ProtectedSuspense>
                          } />
                          {/* Analytics folded into the Reports hub (one
                              reporting surface); old links keep working. */}
                          <Route path="analytics" element={<RedirectWithSearch to="/reports" />} />

                          {/* Reports sub-pages (loaded by ReportsHub) */}
                          <Route path="custom-reports" element={
                            <ProtectedSuspense requirePremium={true}>
                              <CustomReports />
                            </ProtectedSuspense>
                          } />
                          <Route path="summaries" element={
                            <ProtectedSuspense>
                              <FinancialSummaries />
                            </ProtectedSuspense>
                          } />
                          {/* Redirects for consolidated/removed pages */}
                          <Route path="ai-analytics" element={<RedirectWithSearch to="/reports" />} />
                          <Route path="ai-features" element={<RedirectWithSearch to="/reports" />} />
                          <Route path="tax-planning" element={<RedirectWithSearch to="/reports" />} />
                          <Route path="household" element={<RedirectWithSearch to="/settings" />} />
                          <Route path="mobile-features" element={<RedirectWithSearch to="/dashboard" />} />
                          <Route path="business-features" element={<RedirectWithSearch to="/dashboard" />} />
                          <Route path="financial-planning" element={<RedirectWithSearch to="/reports" />} />
                          <Route path="data-intelligence" element={<RedirectWithSearch to="/reports" />} />
                          <Route path="export-manager" element={
                            <ProtectedSuspense>
                              <ExportManager />
                            </ProtectedSuspense>
                          } />
                          <Route path="enhanced-import" element={
                            <ProtectedSuspense>
                              <EnhancedImport />
                            </ProtectedSuspense>
                          } />
                          <Route path="documents" element={
                            <ProtectedSuspense>
                              <Documents />
                            </ProtectedSuspense>
                          } />
                          <Route path="past-imports" element={
                            <ProtectedSuspense>
                              <PastImports />
                            </ProtectedSuspense>
                          } />
                          <Route path="trash" element={
                            <ProtectedSuspense>
                              <Trash />
                            </ProtectedSuspense>
                          } />
                  <Route path="open-banking" element={
                    <ProtectedSuspense>
                      <OpenBanking />
                    </ProtectedSuspense>
                  } />
                  <Route path="performance" element={<RedirectWithSearch to="/dashboard" />} />
                  <Route path="subscription" element={
                    <ProtectedSuspense>
                      <Subscription />
                    </ProtectedSuspense>
                  } />
                  <Route path="advanced" element={<RedirectWithSearch to="/dashboard" />} />
                  {/* The owner's reading of what the feedback form brought.
                      One account may use it and the server decides which
                      (api/feedback/inbox.ts); any other is shown that the
                      address has nothing for it. */}
                  <Route path="feedback-inbox" element={
                    <ProtectedSuspense>
                      <FeedbackInbox />
                    </ProtectedSuspense>
                  } />
                  <Route path="settings">
                    <Route index element={
                      <ProtectedSuspense>
                        <SettingsPage />
                      </ProtectedSuspense>
                    } />
                    <Route path="app" element={
                      <ProtectedSuspense>
                        <AppSettings />
                      </ProtectedSuspense>
                    } />
                    <Route path="data" element={
                      <ProtectedSuspense>
                        <DataManagement />
                      </ProtectedSuspense>
                    } />
                    <Route path="duplicates" element={
                      <ProtectedSuspense>
                        <Duplicates />
                      </ProtectedSuspense>
                    } />
                    <Route path="categories" element={
                      <ProtectedSuspense>
                        <Categories />
                      </ProtectedSuspense>
                    } />
                    <Route path="tags" element={
                      <ProtectedSuspense>
                        <Tags />
                      </ProtectedSuspense>
                    } />
                    <Route path="payees" element={
                      <ProtectedSuspense>
                        <PayeeCleanup />
                      </ProtectedSuspense>
                    } />
                    <Route path="security" element={
                      <ProtectedSuspense>
                        <SecuritySettings />
                      </ProtectedSuspense>
                    } />
                    <Route path="subscription" element={
                      <ProtectedSuspense>
                        <Subscription />
                      </ProtectedSuspense>
                    } />
                    <Route path="security/audit-logs" element={
                      <ProtectedSuspense>
                        <AuditLogs />
                      </ProtectedSuspense>
                    } />
                  </Route>
                        <Route path="forecasting" element={<RedirectWithSearch to="/budget" />} />
                        {/* Last, so it only catches what nothing above claimed.
                            Without it an unknown address rendered a blank page,
                            which reads as a crash rather than a wrong URL. */}
                        <Route path="*" element={<NotFound />} />
                      </Route>
                        </Routes>
                              </Router>
                            </ActivityLoggerProvider>
                        </SupabaseDataLoader>
                    </NotificationProvider>
                  </ToastProvider>
                </SubscriptionProvider>
              </AuthProvider>
            </AppProvider>
          </ThemeProvider>
        </CombinedProvider>
      </SentryErrorBoundary>
    </ErrorBoundary>
    </DebugErrorBoundary>
  );
}

export default App;
