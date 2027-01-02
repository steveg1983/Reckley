import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { Invoke } from '../../services/local/coreTransport';
import { preferences } from '../../services/preferencesService';
import { ShellInvokeContext } from '../shellInvoke';
import { SwitchLedger } from '../SwitchLedger';

const happened: string[] = [];
const show = (invoke: Invoke | null): void => {
  render(
    <ShellInvokeContext.Provider value={invoke}>
      <SwitchLedger reload={() => happened.push('reload')} />
    </ShellInvokeContext.Provider>
  );
};
const press = (): Promise<void> => userEvent.click(screen.getByRole('button', { name: 'Open another ledger…' }));

beforeEach(() => {
  happened.length = 0;
  vi.spyOn(preferences, 'flush').mockImplementation(async () => {
    happened.push('settings');
    return true;
  });
});
afterEach(() => vi.restoreAllMocks());

describe('opening another ledger', () => {
  it('saves the settings, closes the file, and only then starts again', async () => {
    show(async command => { happened.push(command); });
    await press();
    expect(happened).toEqual(['settings', 'close_ledger', 'reload']);
  });

  it('stays where it is, and says so, when the file could not be closed', async () => {
    show(async () => { throw 'restart the window'; });
    await press();
    expect(await screen.findByRole('alert')).toHaveTextContent('This ledger could not be closed: restart the window');
    expect(happened).toEqual(['settings']);
    expect(screen.getByRole('button', { name: 'Open another ledger…' })).toBeEnabled();
  });

  it('is not offered where there is no shell to ask', () => {
    show(null);
    expect(screen.queryByRole('button')).toBeNull();
  });
});
