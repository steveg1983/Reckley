import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import KeyboardShortcutsHelp from './KeyboardShortcutsHelp';

/** The keys drawn beside a shortcut, in order. */
const keysFor = (description: string): string[] => {
  const row = screen.getByText(description).parentElement;
  if (!row) throw new Error(`No row for ${description}`);
  return Array.from(row.querySelectorAll('kbd')).map(key => key.textContent ?? '');
};

describe('KeyboardShortcutsHelp', () => {
  afterEach(() => { vi.restoreAllMocks(); });

  it('draws each key once', () => {
    vi.spyOn(window.navigator, 'userAgent', 'get').mockReturnValue('Mozilla/5.0 (Windows NT 10.0)');
    render(<KeyboardShortcutsHelp isOpen onClose={() => {}} />);

    expect(keysFor('Add new transaction (from any page)')).toEqual(['Alt', 'N']);
    expect(keysFor('Open global search')).toEqual(['Ctrl', 'K']);
    expect(keysFor('Open global search, when not typing')).toEqual(['/']);
    expect(keysFor('Print')).toEqual(['Ctrl', 'P']);
    expect(keysFor('Go to Home')).toEqual(['G', 'H']);
  });

  it('calls Alt by the name a Mac prints on it', () => {
    vi.spyOn(window.navigator, 'userAgent', 'get').mockReturnValue('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)');
    render(<KeyboardShortcutsHelp isOpen onClose={() => {}} />);

    expect(keysFor('Add new transaction (from any page)')).toEqual(['Option', 'N']);
  });

  it('closes on Escape', () => {
    const onClose = vi.fn();
    render(<KeyboardShortcutsHelp isOpen onClose={onClose} />);
    expect(screen.getByRole('dialog', { name: 'Keyboard shortcuts' })).toBeInTheDocument();

    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
