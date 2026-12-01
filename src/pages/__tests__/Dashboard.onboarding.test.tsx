/**
 * When the first-run dialog opens.
 *
 * It is for an empty ledger. Until 1 Dec 2026 it was latched by an effect that
 * asked while the ledger was still loading, when every ledger is empty, so it
 * opened over a full one and stayed. The public demo is where that was seen:
 * ten years of sample data behind a dialog asking which currency to start in.
 *
 * The order of the cases matters once: the first one loads the dialog's lazy
 * chunk, so in the two that expect no dialog its absence is not a chunk that
 * had yet to arrive.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { act, cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import Dashboard from '../Dashboard';
import { AppProvider } from '../../contexts/AppContextSupabase';
import { NotificationProvider } from '../../contexts/NotificationContext';
import { PreferencesProvider } from '../../contexts/PreferencesContext';
import { ToastProvider } from '../../contexts/ToastContext';
import { __resetAppContextValue, __setAppContextValue } from '../../test/mocks/AppContextSupabase';

const renderDashboard = (): void => {
  render(
    <MemoryRouter initialEntries={['/dashboard']}>
      <PreferencesProvider>
        <AppProvider>
          <NotificationProvider>
            <ToastProvider>
              <Routes>
                <Route path="/dashboard" element={<Dashboard />} />
              </Routes>
            </ToastProvider>
          </NotificationProvider>
        </AppProvider>
      </PreferencesProvider>
    </MemoryRouter>
  );
};

/** Long enough for an already-loaded lazy component to mount. */
const settle = async (): Promise<void> => {
  await act(async () => {
    await new Promise(resolve => setTimeout(resolve, 250));
  });
};

describe('the first-run dialog', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    window.history.replaceState({}, '', '/dashboard');
  });

  afterEach(() => {
    cleanup();
    __resetAppContextValue();
    window.history.replaceState({}, '', '/');
  });

  it('opens over a ledger that has loaded empty', async () => {
    __setAppContextValue({ accounts: [], isLoading: false });
    renderDashboard();

    expect(await screen.findByText('Welcome to Reckley', {}, { timeout: 15000 })).toBeInTheDocument();
  }, 20000);

  it('does not open while the ledger is still loading', async () => {
    __setAppContextValue({ accounts: [], isLoading: true });
    renderDashboard();

    await screen.findByRole('heading', { level: 1, name: /dashboard/i });
    await settle();
    expect(screen.queryByText('Welcome to Reckley')).not.toBeInTheDocument();
  }, 20000);

  it('does not open in the demo, even over a ledger the visitor emptied', async () => {
    window.history.replaceState({}, '', '/dashboard?demo=true');
    __setAppContextValue({ accounts: [], isLoading: false });
    renderDashboard();

    await screen.findByRole('heading', { level: 1, name: /dashboard/i });
    await settle();
    expect(screen.queryByText('Welcome to Reckley')).not.toBeInTheDocument();
  }, 20000);
});
