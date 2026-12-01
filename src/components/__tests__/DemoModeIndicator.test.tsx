/**
 * The demo banner, and the address it keeps true.
 *
 * A page that began as a demo is one until it is unloaded (utils/runtimeMode),
 * so nothing here keeps the demo alive. What the banner does is put the flag
 * back on an address that lost it, so that a reload restarts the demo where
 * the visitor was, which is what the banner tells them a reload does.
 */
import React from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { Link, MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import userEvent from '@testing-library/user-event';
import DemoModeIndicator from '../DemoModeIndicator';

const Address = (): React.JSX.Element => {
  const location = useLocation();
  return <div data-testid="address">{`${location.pathname}${location.search}`}</div>;
};

const renderAt = (address: string): void => {
  render(
    <MemoryRouter initialEntries={[address]}>
      <DemoModeIndicator />
      <Address />
      <Routes>
        <Route path="/dashboard" element={<Link to="/accounts?focus=review">a bare link</Link>} />
        <Route path="/accounts" element={<div>Accounts</div>} />
      </Routes>
    </MemoryRouter>
  );
};

describe('the demo banner', () => {
  afterEach(() => {
    window.history.replaceState({}, '', '/');
  });

  it('says what the demo is and how to leave it, by plain links', () => {
    window.history.replaceState({}, '', '/dashboard?demo=true');
    renderAt('/dashboard?demo=true');

    expect(screen.getByText(/nothing is saved, and a reload starts it again/)).toBeInTheDocument();
    // Plain anchors: leaving is a page load, which is what ends a demo.
    expect(screen.getByRole('link', { name: 'Leave the demo' })).toHaveAttribute('href', '/');
    expect(screen.getByRole('link', { name: 'Create an account' })).toHaveAttribute('href', '/');
  });

  it('puts the flag back on an address that lost it, and keeps what else was there', async () => {
    window.history.replaceState({}, '', '/dashboard?demo=true');
    renderAt('/dashboard?demo=true');

    await userEvent.click(screen.getByRole('link', { name: 'a bare link' }));

    expect(screen.getByText('Accounts')).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.getByTestId('address')).toHaveTextContent('/accounts?focus=review&demo=true');
    });
    expect(screen.getByText(/A sample ledger/)).toBeInTheDocument();
  });

  it('is nothing at all outside a demo, and leaves the address alone', () => {
    window.history.replaceState({}, '', '/dashboard');
    renderAt('/dashboard');

    expect(screen.queryByText(/A sample ledger/)).not.toBeInTheDocument();
    expect(screen.getByTestId('address')).toHaveTextContent('/dashboard');
    expect(screen.getByTestId('address')).not.toHaveTextContent('demo');
  });
});
