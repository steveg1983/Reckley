import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import AccountSettingsModal from './AccountSettingsModal';
import type { Account } from '../types';

/**
 * The interest rate on money owed (owner's roadmap, 1 Dec 2026). The real form
 * hook and the real modal, because the refusal is a thrown sentence the hook
 * has to catch and show. Every figure invented.
 */

const loan: Account = {
  id: 'acc-loan',
  name: 'Synthetic Car Loan',
  type: 'loan',
  balance: -8000,
  currency: 'GBP',
  institution: 'Synthetic Finance',
  lastUpdated: new Date('2026-12-01'),
};

const onSave = vi.fn(async () => undefined);
const onClose = vi.fn();

const open = (account: Account) =>
  render(<AccountSettingsModal isOpen onClose={onClose} account={account} onSave={onSave} />);

const rateField = () => screen.getByLabelText('Interest rate (% a year)');
const save = () => fireEvent.click(screen.getByRole('button', { name: /save/i }));

describe('Account Settings: the interest rate', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('is asked of a loan, a mortgage and a liability, and of nothing else', () => {
    const { unmount } = open(loan);
    expect(rateField()).toBeInTheDocument();
    unmount();

    for (const type of ['mortgage', 'liability'] as const) {
      const view = open({ ...loan, type });
      expect(rateField()).toBeInTheDocument();
      view.unmount();
    }
    for (const type of ['current', 'savings', 'credit', 'investment'] as const) {
      const view = open({ ...loan, type });
      expect(screen.queryByLabelText('Interest rate (% a year)')).not.toBeInTheDocument();
      view.unmount();
    }
  });

  it('shows the stored rate, and blank when none was said', () => {
    const { unmount } = open({ ...loan, interestRate: 6.9 });
    expect(rateField()).toHaveValue('6.9');
    unmount();
    open(loan);
    expect(rateField()).toHaveValue('');
  });

  it('saves a typed rate', async () => {
    open(loan);
    fireEvent.change(rateField(), { target: { value: '6.9' } });
    save();
    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));
    expect(onSave.mock.calls[0]).toEqual(['acc-loan', expect.objectContaining({ interestRate: 6.9 })]);
  });

  it('does not send the rate when it was not changed, so a save never depends on the column', async () => {
    open({ ...loan, interestRate: 6.9 });
    fireEvent.change(screen.getByLabelText(/Institution/), { target: { value: 'Another Lender' } });
    save();
    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));
    expect(onSave.mock.calls[0][1]).not.toHaveProperty('interestRate');
  });

  it('clears the rate with null when the field is emptied, and keeps zero as a rate', async () => {
    const first = open({ ...loan, interestRate: 6.9 });
    fireEvent.change(rateField(), { target: { value: '' } });
    save();
    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));
    expect(onSave.mock.calls[0][1]).toMatchObject({ interestRate: null });
    first.unmount();

    onSave.mockClear();
    open(loan);
    fireEvent.change(rateField(), { target: { value: '0' } });
    save();
    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));
    expect(onSave.mock.calls[0][1]).toMatchObject({ interestRate: 0 });
  });

  it('refuses a rate it cannot store, in words, and saves nothing', async () => {
    open(loan);
    fireEvent.change(rateField(), { target: { value: '450' } });
    save();
    expect(await screen.findByText('An interest rate is between 0 and 100.')).toBeInTheDocument();
    expect(onSave).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });
});
