import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { CombinedProvider } from '../CombinedProvider';

vi.mock('../PreferencesContext', () => ({
  PreferencesProvider: ({ children }: { children: React.ReactNode }) => <div data-testid="preferences-provider">{children}</div>
}));

vi.mock('../LayoutContext', () => ({
  LayoutProvider: ({ children }: { children: React.ReactNode }) => <div data-testid="layout-provider">{children}</div>
}));

describe('CombinedProvider', () => {
  beforeEach(() => localStorage.clear());

  it('puts the layout inside the settings, and the page inside both', () => {
    render(<CombinedProvider><div>Test Content</div></CombinedProvider>);

    expect(screen.getByTestId('preferences-provider')).toContainElement(screen.getByTestId('layout-provider'));
    expect(screen.getByTestId('layout-provider')).toContainElement(screen.getByText('Test Content'));
  });

  it('keeps no copy of the ledger in the browser', () => {
    // The retired providers each wrote one on their first render.
    render(<CombinedProvider><div>Test Content</div></CombinedProvider>);

    expect(localStorage.length).toBe(0);
  });
});
