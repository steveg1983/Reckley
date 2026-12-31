/**
 * The Open Banking page in the public demo.
 *
 * The demo has no account behind it, so there is nothing for a bank to be
 * connected to. The first preview (1 Dec 2026) showed this page offering
 * "Connect Bank Account" anyway and asking the server for connections it had
 * no token to ask with. In a demo the page says why, and asks nothing.
 */
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

const clerkAuth = { getToken: async () => null, isLoaded: true };
vi.mock('@clerk/clerk-react', () => ({
  useAuth: () => clerkAuth
}));

const refreshConnections = vi.fn(async () => []);
vi.mock('../../services/bankConnectionService', () => ({
  bankConnectionService: {
    setAuthTokenProvider: vi.fn(),
    areConnectionsKnown: () => true,
    refreshConnections: () => refreshConnections()
  }
}));

import OpenBanking from '../OpenBanking';

const renderPage = (): void => {
  render(
    <MemoryRouter>
      <OpenBanking />
    </MemoryRouter>
  );
};

describe('the Open Banking page in a demo', () => {
  afterEach(() => {
    window.history.replaceState({}, '', '/');
  });

  it('says it needs an account, offers no connection and asks the server nothing', () => {
    window.history.replaceState({}, '', '/open-banking?demo=true');
    renderPage();

    expect(screen.getByText('This part needs an account')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /connect bank account/i })).not.toBeInTheDocument();
    expect(refreshConnections).not.toHaveBeenCalled();
  });

  it('is the page it always was outside a demo', async () => {
    window.history.replaceState({}, '', '/open-banking');
    renderPage();

    expect(await screen.findByRole('button', { name: /connect bank account/i })).toBeInTheDocument();
    expect(screen.queryByText('This part needs an account')).not.toBeInTheDocument();
  });
});
