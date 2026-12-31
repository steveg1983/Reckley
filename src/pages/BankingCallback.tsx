import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { SignInButton, useAuth as useClerkAuth } from '@clerk/clerk-react';
import PageWrapper from '../components/PageWrapper';
import { bankConnectionService } from '../services/bankConnectionService';
import { createScopedLogger } from '../loggers/scopedLogger';
import { releaseBankConnectionHold } from '../utils/bankConnectionHold';
import { APP_RETURN_ADDRESS, isAppReturn } from '../services/banking/appReturn';
import { isNativeShell } from '../services/push/nativeShell';

const logger = createScopedLogger('BankingCallback');

type Status = 'idle' | 'working' | 'success' | 'error';

/** This page has no app bar over it, so in the iPhone app it pays the status bar itself. */
const UNDER_THE_CLOCK = { paddingTop: 'calc(1rem + var(--wt-status-bar-inset, 0px))' };

/**
 * Where a bank sends a person back to, with a code that works once.
 *
 * NOBODY MAY BE SIGNED IN HERE (31 Dec 2026). A phone's banking app hands the
 * person back to the phone's own browser, not to the Reckley app they started
 * in, and that browser has its own sign-in. The page used to try anyway and
 * say "Missing authentication token". It asks for the sign-in now, and comes
 * back to this address with the code still on it.
 *
 * STARTED IN THE IPHONE APP, it offers the way back there first
 * (services/banking/appReturn), whoever is signed in here: the code works once,
 * and finishing in this browser would leave the app waiting. Finishing here is
 * still offered, below it.
 *
 * It never finishes WITHOUT a sign-in: the server holds the code to the
 * account that asked for it, which is what stops somebody being sent a link
 * that adds their bank to another person's account.
 */
export default function BankingCallback() {
  const navigate = useNavigate();
  const { getToken, isLoaded, isSignedIn } = useClerkAuth();
  const [status, setStatus] = useState<Status>('idle');
  const [connectionId, setConnectionId] = useState<string | null>(null);
  /**
   * Whether this visit began signed out. Signing in usually loads the page
   * again; when it does not, the person presses Finish. Carrying on by itself
   * could spend the code just before that reload spent it a second time.
   */
  const [beganSignedOut, setBeganSignedOut] = useState(false);
  const [message, setMessage] = useState('Preparing to connect your bank...');

  const params = useMemo(() => new URLSearchParams(window.location.search), []);
  const code = params.get('code');
  const state = params.get('state');
  const error = params.get('error');
  const errorDescription = params.get('error_description');
  const [stayHere, setStayHere] = useState(false);
  const offerTheApp = !stayHere && isAppReturn(state) && !isNativeShell();

  const notifyOpener = useCallback((payload: { status: 'success' | 'error'; error?: string; connectionId?: string }) => {
    // An outcome either way ends the bank's hold on "when I leave the app".
    releaseBankConnectionHold();
    if (window.opener && !window.opener.closed) {
      window.opener.postMessage(
        {
          type: 'reckley:bank-oauth-complete',
          ...payload
        },
        window.location.origin
      );
    }
  }, []);

  // When we run as an OAuth popup, close ourselves once the opener has been
  // notified — on error/cancel as well as success. Leaving the popup open left
  // a second app window running, which (on Safari) could trigger a cross-tab
  // reload loop. No-op for the full-page redirect flow (no window.opener), where
  // the in-page buttons below are the correct exit.
  const closeIfPopup = useCallback((delayMs: number) => {
    if (window.opener && !window.opener.closed) {
      window.setTimeout(() => window.close(), delayMs);
    }
  }, []);

  // The bank's code works once, so nothing here may send it twice.
  const spent = useRef(false);
  const finish = useCallback(async (bankCode: string, bankState: string): Promise<void> => {
    if (spent.current) return;
    spent.current = true;
    setStatus('working');
    setMessage('Finalising your bank connection...');
    try {
      bankConnectionService.setAuthTokenProvider(() => getToken());
      const connection = await bankConnectionService.handleOAuthCallback(bankCode, bankState);
      setStatus('success');
      setConnectionId(connection?.id ?? null);
      setMessage(
        connection?.id
          ? 'Bank connection successful. Next, choose which accounts to link.'
          : 'Bank connection successful.'
      );
      notifyOpener({ status: 'success', connectionId: connection?.id });
      closeIfPopup(800);
    } catch (err) {
      logger.error('Banking callback failed', err as Error);
      setStatus('error');
      const errorMessage = err instanceof Error ? err.message : 'Unable to complete bank connection.';
      setMessage(errorMessage);
      notifyOpener({ status: 'error', error: errorMessage });
      closeIfPopup(1200);
    }
  }, [getToken, notifyOpener, closeIfPopup]);

  useEffect(() => {
    if (!isLoaded) {
      return;
    }

    if (offerTheApp) {
      return;
    }

    if (error) {
      setStatus('error');
      setMessage(errorDescription || error);
      notifyOpener({ status: 'error', error: errorDescription || error });
      closeIfPopup(1200);
      return;
    }

    if (!code || !state) {
      setStatus('error');
      setMessage('Missing authorization details from bank connection.');
      notifyOpener({
        status: 'error',
        error: 'Missing authorization details from bank connection.'
      });
      closeIfPopup(1200);
      return;
    }

    if (!isSignedIn) {
      setBeganSignedOut(true);
      return;
    }

    if (!beganSignedOut) {
      void finish(code, state);
    }
  }, [code, state, error, errorDescription, isLoaded, isSignedIn, beganSignedOut, offerTheApp, finish, notifyOpener, closeIfPopup]);

  const primary = 'flex items-center justify-center px-4 py-2 border border-transparent dark:border-white/20 bg-[#1a2332] text-white rounded-lg hover:bg-[#2d3a4d]';

  if (offerTheApp) {
    return (
      <div className="p-4" style={UNDER_THE_CLOCK}>
        <PageWrapper title="Bank Connection">
          <div className="max-w-xl mx-auto bg-white dark:bg-gray-800 rounded-2xl shadow p-8 text-center space-y-4">
            <h2 className="text-2xl font-semibold text-gray-900 dark:text-white">Return to the Reckley app</h2>
            <p className="text-gray-600 dark:text-gray-300">
              {error
                ? 'The bank did not finish the connection. Go back to the app to see why and try again.'
                : 'Your bank has approved the connection. Go back to the app within the next few minutes to finish it.'}
            </p>
            <div className="flex flex-col sm:flex-row gap-3 justify-center">
              <a href={`${APP_RETURN_ADDRESS}${window.location.search}`} className={primary}>
                Open the Reckley app
              </a>
              <button
                type="button"
                onClick={() => setStayHere(true)}
                className="flex items-center justify-center px-4 py-2 bg-gray-200 text-gray-800 rounded-lg hover:bg-gray-300 dark:bg-gray-700 dark:text-gray-200 dark:hover:bg-gray-600"
              >
                Finish here instead
              </button>
            </div>
          </div>
        </PageWrapper>
      </div>
    );
  }

  if (beganSignedOut && status === 'idle' && code && state) {
    return (
      <div className="p-4" style={UNDER_THE_CLOCK}>
        <PageWrapper title="Bank Connection">
          <div className="max-w-xl mx-auto bg-white dark:bg-gray-800 rounded-2xl shadow p-8 text-center space-y-4">
            <h2 className="text-2xl font-semibold text-gray-900 dark:text-white">
              {isSignedIn ? 'One more step' : 'Sign in to finish'}
            </h2>
            <p className="text-gray-600 dark:text-gray-300">
              {isSignedIn
                ? 'You are signed in. Finish now to connect your bank.'
                : 'Your bank has approved the connection, but Reckley is not signed in here. Your bank may have opened this page in a different browser from the one you started in, or outside the Reckley app. Sign in with the same account within the next few minutes to finish.'}
            </p>
            {isSignedIn ? (
              <button type="button" onClick={() => void finish(code, state)} className={primary}>
                Finish connecting
              </button>
            ) : (
              <SignInButton mode="modal" forceRedirectUrl={window.location.href}>
                <button type="button" className={primary}>
                  Sign in
                </button>
              </SignInButton>
            )}
          </div>
        </PageWrapper>
      </div>
    );
  }

  return (
    <div className="p-4" style={UNDER_THE_CLOCK}>
      <PageWrapper title="Bank Connection">
        <div className="max-w-xl mx-auto bg-white dark:bg-gray-800 rounded-2xl shadow p-8 text-center space-y-4">
          <h2 className="text-2xl font-semibold text-gray-900 dark:text-white">
            {status === 'success' ? 'Connected' : status === 'error' ? 'Connection Issue' : 'Connecting...'}
          </h2>
          <p className="text-gray-600 dark:text-gray-300">{message}</p>
          {/* The primary action is the NEXT step, not a tour of the app. On
              success that is choosing which accounts to link — carrying the
              connection id so Open Banking opens straight into the picker
              instead of leaving the user to find it. (The popup flow gets there
              by postMessage; a full-page redirect has no opener, so the id
              travels in the URL.) The old primary pointed at /settings/data,
              which stopped managing bank connections when import and export
              were consolidated. */}
          <div className="flex flex-col sm:flex-row gap-3 justify-center">
            <button
              onClick={() =>
                navigate(connectionId ? `/open-banking?link=${encodeURIComponent(connectionId)}` : '/open-banking')
              }
              className={primary}
            >
              {status === 'success' && connectionId ? 'Choose accounts to link' : 'Go to Open Banking'}
            </button>
            <button
              onClick={() => navigate('/accounts')}
              className="flex items-center justify-center px-4 py-2 bg-gray-200 text-gray-800 rounded-lg hover:bg-gray-300 dark:bg-gray-700 dark:text-gray-200 dark:hover:bg-gray-600"
            >
              Not now
            </button>
          </div>
        </div>
      </PageWrapper>
    </div>
  );
}
