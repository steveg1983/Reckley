import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ImportRule } from '../../types/importRules';

const store = vi.hoisted(() => ({ list: vi.fn(), insert: vi.fn(), update: vi.fn(), remove: vi.fn() }));
vi.mock('@rules-store', () => ({ defaultRulesStore: () => store }));

const saved = (over: Partial<ImportRule> = {}): ImportRule => ({
  id: 'r-1', name: 'Corner shop', enabled: true, priority: 1, conditions: [], actions: [],
  createdAt: new Date(), updatedAt: new Date(), ...over
});

/** The screen over a service nothing has read yet, as after a reload. */
const open = async (): Promise<void> => {
  vi.resetModules();
  const { default: ImportRulesManager } = await import('../ImportRulesManager');
  const { default: Host } = await import('../common/AskUserHost');
  render(<><ImportRulesManager /><Host /></>);
};

describe('the import rules screen', () => {
  beforeEach(() => {
    localStorage.clear();
    Object.values(store).forEach(fn => fn.mockReset().mockResolvedValue(undefined));
    store.list.mockResolvedValue([saved()]);
  });

  it('never says there are none when they could not be read, and tries again when asked', async () => {
    store.list.mockRejectedValueOnce(new Error('offline'));
    await open();
    expect(await screen.findByRole('alert')).toHaveTextContent(/could not be loaded/);
    expect(screen.queryByText('No import rules configured')).not.toBeInTheDocument();
    // A rule added now would be replaced when the account's own arrive.
    expect(screen.getByRole('button', { name: /Add Rule/ })).toBeDisabled();

    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('Corner shop')).toBeInTheDocument();
  });

  it('says a change was not saved, and shows the rule as it still is', async () => {
    store.update.mockRejectedValueOnce(new Error('offline'));
    await open();
    await screen.findByText('Corner shop');
    fireEvent.click(screen.getByRole('button', { name: 'Turn off Corner shop' }));

    expect(await screen.findByRole('alertdialog')).toHaveTextContent(/could not be saved to your account/);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Turn off Corner shop' })).toBeInTheDocument());
  });
});
