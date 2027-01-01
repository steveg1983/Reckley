import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import SecuritySettings from '../SecuritySettings';
import { securityService } from '../../../services/securityService';
import { SESSION_ENDS_ON_LEAVE, SESSION_LOCKS_ON_LEAVE } from '../../../hooks/useSessionTimeout';

const phone = vi.hoisted(() => ({
  available: true,
  enabled: false,
  method: 'fingerprint' as 'face' | 'fingerprint' | 'passcode' | null,
  passes: true
}));

vi.mock('@service', () => ({ DangerZone: () => null }));
vi.mock('../../../services/appLock/appLock', () => ({
  appLockAvailable: () => phone.available,
  appLockStatus: async () => ({ enabled: phone.enabled, method: phone.method }),
  turnAppLockOn: async () => phone.passes,
  turnAppLockOff: async () => undefined
}));

const open = (): void => {
  render(<MemoryRouter><SecuritySettings /></MemoryRouter>);
};
const box = (): HTMLSelectElement => screen.getByLabelText<HTMLSelectElement>('Session timeout');
const choose = (value: number): void => {
  fireEvent.change(box(), { target: { value: String(value) } });
};
const LOCK = 'Lock when I leave the app';

describe('Lock when I leave the app', () => {
  beforeEach(() => {
    Object.assign(phone, { available: true, enabled: false, method: 'fingerprint', passes: true });
    securityService.updateSecuritySettings({ sessionTimeout: SESSION_ENDS_ON_LEAVE });
  });

  it('is offered only where the app can do it', async () => {
    phone.available = false;
    open();
    expect(screen.queryByRole('option', { name: LOCK })).not.toBeInTheDocument();
  });

  it('is turned on once the check is passed, and says what that means', async () => {
    open();
    await screen.findByRole('option', { name: LOCK });
    choose(SESSION_LOCKS_ON_LEAVE);
    expect(await screen.findByText(/opens with your fingerprint/)).toBeInTheDocument();
    expect(box().value).toBe(String(SESSION_LOCKS_ON_LEAVE));
    expect(securityService.getSecuritySettings().sessionTimeout).toBe(SESSION_LOCKS_ON_LEAVE);
  });

  it('changes nothing when the check is not passed', async () => {
    phone.passes = false;
    open();
    await screen.findByRole('option', { name: LOCK });
    choose(SESSION_LOCKS_ON_LEAVE);
    expect(await screen.findByRole('alert')).toHaveTextContent('not turned on');
    expect(box().value).toBe(String(SESSION_ENDS_ON_LEAVE));
    expect(securityService.getSecuritySettings().sessionTimeout).toBe(SESSION_ENDS_ON_LEAVE);
  });

  it('never claims a lock the phone says is off', async () => {
    securityService.updateSecuritySettings({ sessionTimeout: SESSION_LOCKS_ON_LEAVE });
    open();
    await screen.findByRole('option', { name: LOCK });
    await waitFor(() => expect(box().value).toBe('0'));
  });

  it('asks for a passcode on a phone that has none', async () => {
    phone.method = null;
    open();
    expect(await screen.findByText(/Set a passcode on this phone/)).toBeInTheDocument();
    expect(screen.queryByRole('option', { name: LOCK })).not.toBeInTheDocument();
  });
});
