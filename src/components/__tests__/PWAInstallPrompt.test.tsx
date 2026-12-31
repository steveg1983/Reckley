import { describe, expect, it, vi } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import PWAInstallPrompt from '../PWAInstallPrompt';
import OfflineIndicator from '../OfflineIndicator';
import { ABOVE_BOTTOM_NAV } from '../layout/chromeOffsets';

/**
 * Both cards sit at the foot of the window, where a phone has its bottom bar.
 * Until 31 Dec 2026 they were drawn beneath it and could not be read.
 */
describe('cards at the foot of the window', () => {
  it('asks the phone\'s bottom bar how much room it takes', () => {
    expect(ABOVE_BOTTOM_NAV).toContain('var(--wt-bottom-nav-clearance');
  });

  it('puts the offline message clear of the bar', () => {
    render(<OfflineIndicator />);
    act(() => { window.dispatchEvent(new Event('offline')); });
    const card = screen.getByText(/You.re offline/).closest<HTMLElement>('.fixed');
    expect(card?.className).not.toMatch(/\bbottom-/);
    expect(card?.style.bottom).toBe(ABOVE_BOTTOM_NAV);
  });

  it('puts the install card clear of the bar, with Reckley\'s own icon and a named close button', () => {
    vi.useRealTimers();
    vi.useFakeTimers();
    render(<PWAInstallPrompt />);
    act(() => { window.dispatchEvent(new Event('beforeinstallprompt')); });
    act(() => { vi.advanceTimersByTime(30000); });
    const card = screen.getByText('Install Reckley').closest<HTMLElement>('.fixed');
    expect(card?.style.bottom).toBe(ABOVE_BOTTOM_NAV);
    expect(card?.querySelector('img')).toHaveAttribute('src', '/icon-192.png');
    expect(screen.queryByText('W')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: "Don't offer this again" })).toBeInTheDocument();
    vi.useRealTimers();
  });
});
