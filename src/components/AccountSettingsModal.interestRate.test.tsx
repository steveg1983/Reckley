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

describe('Account Settings: interest added in full at the start (owner, 3 Dec 2026)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  const method = () => screen.getByLabelText('How is interest charged?');

  it('asks the three figures in place of the rate, and shows what they come to', () => {
    open(loan);
    fireEvent.change(method(), { target: { value: 'added' } });
    expect(screen.queryByLabelText('Interest rate (% a year)')).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Amount borrowed'), { target: { value: '50000' } });
    fireEvent.change(screen.getByLabelText('Monthly payment'), { target: { value: '1000' } });
    fireEvent.change(screen.getByLabelText('Number of monthly payments'), { target: { value: '60' } });
    const figures = screen.getByTestId('account-loan-figures');
    expect(figures).toHaveTextContent('of which about £10,000.00 is interest over the whole loan.');
    expect(figures).toHaveTextContent('That is a flat rate of about 4% a year, or about 7.7% APR.');
  });

  it('saves the method and the three figures, with the number of payments worked out from a total', async () => {
    open(loan);
    fireEvent.change(method(), { target: { value: 'added' } });
    fireEvent.change(screen.getByLabelText('Amount borrowed'), { target: { value: '50,000' } });
    fireEvent.change(screen.getByLabelText('Monthly payment'), { target: { value: '1,000' } });
    fireEvent.change(screen.getByLabelText('Or the total to repay'), { target: { value: '60,000' } });
    save();
    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));
    expect(onSave.mock.calls[0][1]).toMatchObject({
      interestMethod: 'added', loanAmountBorrowed: 50000, loanMonthlyPayment: 1000, loanTermMonths: 60,
    });
    expect(onSave.mock.calls[0][1]).not.toHaveProperty('interestRate');
  });

  it('refuses figures that cannot all be right, in words, and saves nothing', async () => {
    open(loan);
    fireEvent.change(method(), { target: { value: 'added' } });
    fireEvent.change(screen.getByLabelText('Amount borrowed'), { target: { value: '50000' } });
    fireEvent.change(screen.getByLabelText('Monthly payment'), { target: { value: '500' } });
    fireEvent.change(screen.getByLabelText('Number of monthly payments'), { target: { value: '60' } });
    save();
    expect(await screen.findByText(/^The payments come to less than was borrowed/)).toBeInTheDocument();
    expect(onSave).not.toHaveBeenCalled();
  });

  it('sends none of the terms when none changed', async () => {
    open({ ...loan, interestMethod: 'added', loanAmountBorrowed: 9000, loanMonthlyPayment: 200, loanTermMonths: 48 });
    expect(screen.getByLabelText('Amount borrowed')).toHaveValue('9000');
    fireEvent.change(screen.getByLabelText(/Institution/), { target: { value: 'Another Lender' } });
    save();
    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));
    for (const key of ['interestMethod', 'loanAmountBorrowed', 'loanMonthlyPayment', 'loanTermMonths', 'interestRate']) {
      expect(onSave.mock.calls[0][1]).not.toHaveProperty(key);
    }
  });
});
