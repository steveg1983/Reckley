import { describe, expect, it } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import Settings from '../Settings';
import SecuritySettings from '../settings/SecuritySettings';
import { AllProviders } from '../../test/testUtils';

describe('Settings', () => {
  it('leads to its own pages', async () => {
    render(<Settings />, { wrapper: AllProviders });
    const pages = await screen.findByRole('navigation', { name: 'Settings pages' });
    const goesTo = within(pages).getAllByRole('link').map(link => link.getAttribute('href'));
    expect(goesTo).toEqual(['/settings/app', '/settings/data', '/settings/security']);
  });

  it('claims nothing the app does not have', async () => {
    render(<Settings />, { wrapper: AllProviders });
    await screen.findByRole('heading', { name: 'Features' });
    expect(screen.queryByText(/goal/i)).toBeNull();
    expect(screen.queryByText(/nothing is estimated/i)).toBeNull();
  });
});

describe('Security', () => {
  it('reports no count of failed sign-ins, because nothing counts them', async () => {
    render(<SecuritySettings />, { wrapper: AllProviders });
    expect(await screen.findByRole('button', { name: 'View Audit Logs' })).toBeInTheDocument();
    expect(screen.queryByText(/failed login/i)).toBeNull();
    expect(screen.queryByText(/last login/i)).toBeNull();
  });
});
