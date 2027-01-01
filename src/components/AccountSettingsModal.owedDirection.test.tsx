import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import AccountSettingsModal from './AccountSettingsModal';
import type { Account } from '../types';

/**
 * Which way round a loan is, on an account that already exists (owner, 3 Dec
 * 2026). The real form hook and the real modal. Every figure invented.
 */

const loan: Account = {
  id: 'acc-loan',
  name: 'Synthetic Car Loan',
  type: 'loan',
  balance: -8000,
  openingBalance: -8000,
  currency: 'GBP',
  institution: 'Synthetic Finance',
  lastUpdated: new Date('2026-12-01'),
};

const onSave = vi.fn(async () => undefined);
const onClose = vi.fn();

const open = (account: Account) =>
  render(<AccountSettingsModal isOpen onClose={onClose} account={account} onSave={onSave} />);

const amount = () => screen.getByLabelText('Opening balance amount');
const owe = () => screen.getByRole('button', { name: /I owe it/ });
const owed = () => screen.getByRole('button', { name: /I am owed it/ });
const save = () => fireEvent.click(screen.getByRole('button', { name: /save/i }));
// What a save sends. Undefined: the figure came back as it was stored, so none
// was sent. A sign read the wrong way would be a change, and would be.
const savedOpening = async () => {
  await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));
  return onSave.mock.calls[0]?.[1]?.openingBalance;
};

describe('Account Settings: a loan is owed or owing', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('shows a loan you owe without a sign, answered "I owe it", and saves it back unchanged', async () => {
    open(loan);
    expect(amount()).toHaveValue('8,000.00');
    expect(owe()).toHaveAttribute('aria-pressed', 'true');
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    save();
    expect(await savedOpening()).toBeUndefined();
  });

  it('reads a loan stored the other way round as owed to you, and saves it back unchanged', async () => {
    open({ ...loan, balance: 8000, openingBalance: 8000 });
    expect(amount()).toHaveValue('8,000.00');
    expect(owed()).toHaveAttribute('aria-pressed', 'true');
    save();
    expect(await savedOpening()).toBeUndefined();
  });

  it('says what changing the answer does before it is saved, then saves the other side', async () => {
    open({ ...loan, balance: 8000, openingBalance: 8000 });
    fireEvent.click(owe());
    expect(screen.getByRole('status')).toHaveTextContent(
      'This changes the opening balance from £8,000.00 you are owed to £8,000.00 you owe. The account\'s balance will move by £16,000.00.'
    );
    save();
    expect(await savedOpening()).toBe(-8000);
  });

  it('is not asked of a liability or a card, which keep a signed figure', async () => {
    for (const type of ['liability', 'credit', 'current'] as const) {
      const view = open({ ...loan, type });
      expect(screen.queryByRole('button', { name: /I owe it/ })).not.toBeInTheDocument();
      expect(amount()).toHaveValue('-8,000.00');
      view.unmount();
    }
    open({ ...loan, type: 'credit' });
    save();
    expect(await savedOpening()).toBeUndefined();
  });

  it('moves the sign into the answer when an account is retyped as a loan, and back out again', async () => {
    open({ ...loan, type: 'liability' });
    const type = screen.getByLabelText('Account Type');
    fireEvent.change(type, { target: { value: 'loan' } });
    expect(amount()).toHaveValue('8,000.00');
    expect(owe()).toHaveAttribute('aria-pressed', 'true');
    fireEvent.change(type, { target: { value: 'liability' } });
    expect(amount()).toHaveValue('-8,000.00');
    save();
    expect(await savedOpening()).toBeUndefined();
  });
});
