import React from 'react';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { PreferencesProvider } from '../../../contexts/PreferencesContext';
import { ToastProvider } from '../../../contexts/ToastContext';
import { __setAppContextValue, __resetAppContextValue } from '../../../test/mocks/AppContextSupabase';
import RecurringCommitmentsReport from '../RecurringCommitmentsReport';
import { recurringAnswerKey } from '../../../utils/suggestionDismissals';
import { normalisePayeeKey } from '../../../utils/recurringDetection';
import type { Account, SuggestionDismissal, Transaction } from '../../../types';

/**
 * Three kinds of regular money on one page (owner, 2 Dec 2026): payments out
 * are what "Committed each year" counts; regular income has a section and a
 * yearly figure of its own; transfers between the user's own accounts have a
 * section and no total. Every payee and figure invented.
 */

const CURRENT: Account = {
  id: 'acc-current', name: 'Synthetic Current', type: 'current', balance: 0,
  currency: 'GBP', lastUpdated: new Date(), openingBalance: 0, isActive: true,
};
const SAVER: Account = { ...CURRENT, id: 'acc-saver', name: 'Synthetic Saver', type: 'savings' };

/** Six monthly rows, the most recent ten days ago. */
const sixMonths = (make: (date: Date, i: number) => Transaction[]): Transaction[] => {
  const now = new Date();
  return Array.from({ length: 6 }, (_, i) =>
    make(new Date(now.getFullYear(), now.getMonth() - i, now.getDate() - 10), i)).flat();
};

const ledger = (): Transaction[] => [
  ...sixMonths((date, i) => [{
    id: `sub-${i}`, accountId: CURRENT.id, description: 'FLIXWATCH.COM', amount: -10,
    date, type: 'expense', category: 'cat-x',
  }]),
  ...sixMonths((date, i) => [{
    id: `pay-${i}`, accountId: CURRENT.id, description: 'EMPLOYER PAYROLL', amount: 2000,
    date, type: 'income', category: 'cat-salary',
  }]),
  ...sixMonths((date, i) => [
    { id: `so-out-${i}`, accountId: CURRENT.id, description: 'TO SAVER', amount: -300,
      date, type: 'transfer', category: '', linkedTransferId: `so-in-${i}` },
    { id: `so-in-${i}`, accountId: SAVER.id, description: 'TO SAVER', amount: 300,
      date, type: 'transfer', category: '', linkedTransferId: `so-out-${i}` },
  ]),
];

const dismissSuggestion = vi.fn(async () => {});
const restoreSuggestion = vi.fn(async () => {});
const refreshSuggestionDismissals = vi.fn(async () => {});

const renderReport = (dismissals: SuggestionDismissal[] = []): void => {
  __setAppContextValue({
    accounts: [CURRENT, SAVER],
    transactions: ledger(),
    isLoading: false,
    suggestionDismissals: dismissals,
    suggestionDismissalsStatus: 'ready',
    refreshSuggestionDismissals,
    dismissSuggestion,
    restoreSuggestion,
  });
  render(
    <MemoryRouter>
      <PreferencesProvider>
        <ToastProvider>
          <RecurringCommitmentsReport />
        </ToastProvider>
      </PreferencesProvider>
    </MemoryRouter>
  );
};

const confirmedOn = (accountId: string, direction: 'in' | 'out', description: string): SuggestionDismissal => ({
  id: `dis-${accountId}-${description}`,
  kind: 'recurring-confirmed',
  subjectKey: recurringAnswerKey(accountId, direction, normalisePayeeKey(description)),
  subjectIds: [],
  dismissedAt: new Date(),
});

beforeEach(() => {
  dismissSuggestion.mockClear();
  restoreSuggestion.mockClear();
});

afterEach(() => {
  __resetAppContextValue();
});

describe('Recurring Payments: three kinds of regular money', () => {
  it('Committed each year counts the payment out only: not the salary, not the standing order', () => {
    renderReport();
    // £10 a month, and nothing else.
    expect(screen.getByText('Committed each year').parentElement).toHaveTextContent('£120.00');
    expect(screen.getByText(/^1 recurring payment/)).toBeInTheDocument();
  });

  it('regular income has its own section and its own yearly figure', () => {
    renderReport();
    const income = screen.getByRole('region', { name: /Regular income/ });
    expect(within(income).getByText('EMPLOYER PAYROLL')).toBeInTheDocument();
    expect(within(income).getByTestId('income-each-year')).toHaveTextContent('£24,000.00');
    expect(within(income).getByRole('button', { name: 'Confirm' })).toBeInTheDocument();
    expect(within(income).getByRole('button', { name: 'Not recurring' })).toBeInTheDocument();
  });

  it('a linked standing order is one row in its own section, with no total, naming where it goes', () => {
    renderReport();
    const transfers = screen.getByRole('region', { name: /Regular transfers between your accounts/ });
    const rows = within(transfers).getAllByRole('listitem');
    expect(rows).toHaveLength(1);
    expect(rows[0]).toHaveTextContent('TO SAVER');
    expect(rows[0]).toHaveTextContent('to Synthetic Saver');
    expect(rows[0]).not.toHaveTextContent('a year');
    expect(screen.getAllByText('TO SAVER')).toHaveLength(1);
  });

  it('Confirm on the standing order stores one verdict, on the leg the money leaves', async () => {
    renderReport();
    const transfers = screen.getByRole('region', { name: /Regular transfers between your accounts/ });
    fireEvent.click(within(transfers).getByRole('button', { name: 'Confirm' }));
    await waitFor(() => expect(dismissSuggestion).toHaveBeenCalledTimes(1));
    expect(dismissSuggestion).toHaveBeenCalledWith(
      'recurring-confirmed', recurringAnswerKey(CURRENT.id, 'out', normalisePayeeKey('TO SAVER')), []
    );
  });

  it('a verdict given on the other leg reads as confirmed here, and Undo withdraws the one stored', async () => {
    renderReport([confirmedOn(SAVER.id, 'in', 'TO SAVER')]);
    const transfers = screen.getByRole('region', { name: /Regular transfers between your accounts/ });
    expect(within(transfers).getByText('Confirmed')).toBeInTheDocument();
    fireEvent.click(within(transfers).getByRole('button', { name: 'Undo' }));
    await waitFor(() => expect(restoreSuggestion).toHaveBeenCalledWith(
      'recurring-confirmed', recurringAnswerKey(SAVER.id, 'in', normalisePayeeKey('TO SAVER'))
    ));
  });
});
