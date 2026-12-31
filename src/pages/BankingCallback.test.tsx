import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import type { ReactNode } from 'react';
import BankingCallback from './BankingCallback';

const auth = { isLoaded: true, isSignedIn: false, getToken: () => Promise.resolve('t') };
const { handleOAuthCallback, signInReturnsTo } = vi.hoisted(() => ({
  handleOAuthCallback: vi.fn(),
  signInReturnsTo: vi.fn()
}));

vi.mock('@clerk/clerk-react', () => ({
  useAuth: () => auth,
  SignInButton: ({ children, forceRedirectUrl }: { children: ReactNode; forceRedirectUrl?: string }) => {
    signInReturnsTo(forceRedirectUrl);
    return <>{children}</>;
  }
}));
vi.mock('../services/bankConnectionService', () => ({
  bankConnectionService: { setAuthTokenProvider: vi.fn(), handleOAuthCallback }
}));

const page = () => (
  <MemoryRouter>
    <BankingCallback />
  </MemoryRouter>
);

describe('BankingCallback', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    auth.isSignedIn = false;
    handleOAuthCallback.mockResolvedValue({ id: 'connection-1' });
    window.history.replaceState(null, '', '/auth/callback?code=abc&state=xyz');
  });

  it('finishes by itself when somebody is signed in', async () => {
    auth.isSignedIn = true;
    render(page());
    expect(await screen.findByText('Connected')).toBeInTheDocument();
    expect(handleOAuthCallback).toHaveBeenCalledTimes(1);
    expect(handleOAuthCallback).toHaveBeenCalledWith('abc', 'xyz');
  });

  it('asks for a sign-in instead of failing, and keeps the code for afterwards', () => {
    render(page());
    expect(screen.getByRole('heading', { name: 'Sign in to finish' })).toBeInTheDocument();
    expect(signInReturnsTo).toHaveBeenCalledWith(expect.stringContaining('/auth/callback?code=abc&state=xyz'));
    expect(handleOAuthCallback).not.toHaveBeenCalled();
  });

  it('spends the code once, on the press, when signing in did not reload the page', async () => {
    const view = render(page());
    auth.isSignedIn = true;
    view.rerender(page());
    const finish = await screen.findByRole('button', { name: 'Finish connecting' });
    expect(handleOAuthCallback).not.toHaveBeenCalled();
    fireEvent.click(finish);
    expect(await screen.findByText('Connected')).toBeInTheDocument();
    await waitFor(() => expect(handleOAuthCallback).toHaveBeenCalledTimes(1));
  });

  it('says what the bank said, signed in or not', () => {
    window.history.replaceState(null, '', '/auth/callback?error=access_denied&error_description=You%20cancelled');
    render(page());
    expect(screen.getByText('You cancelled')).toBeInTheDocument();
    expect(screen.queryByText('Sign in to finish')).not.toBeInTheDocument();
  });

  describe('started in the iPhone app', () => {
    const search = '?code=abc&state=app.xyz.sig';
    beforeEach(() => window.history.replaceState(null, '', `/auth/callback${search}`));
    afterEach(() => Reflect.deleteProperty(window, 'Capacitor'));

    it('offers the way back to the app, and spends nothing, even when signed in here', () => {
      auth.isSignedIn = true;
      render(page());
      expect(screen.getByRole('link', { name: 'Open the Reckley app' })).toHaveAttribute('href', `reckley://auth/callback${search}`);
      expect(handleOAuthCallback).not.toHaveBeenCalled();
    });

    it('finishes here when that is chosen', async () => {
      auth.isSignedIn = true;
      render(page());
      fireEvent.click(screen.getByRole('button', { name: 'Finish here instead' }));
      expect(await screen.findByText('Connected')).toBeInTheDocument();
      expect(handleOAuthCallback).toHaveBeenCalledWith('abc', 'app.xyz.sig');
    });

    it('finishes by itself once it is inside the app', async () => {
      Object.defineProperty(window, 'Capacitor', { value: { isNativePlatform: () => true }, configurable: true });
      auth.isSignedIn = true;
      render(page());
      expect(await screen.findByText('Connected')).toBeInTheDocument();
      expect(handleOAuthCallback).toHaveBeenCalledTimes(1);
    });

    it('takes a refusal back to the app too', () => {
      window.history.replaceState(null, '', '/auth/callback?error=access_denied&state=app.xyz.sig');
      render(page());
      expect(screen.getByText(/did not finish the connection/)).toBeInTheDocument();
      expect(screen.getByRole('link', { name: 'Open the Reckley app' })).toHaveAttribute('href', 'reckley://auth/callback?error=access_denied&state=app.xyz.sig');
    });
  });
});
