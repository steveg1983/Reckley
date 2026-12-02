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

const CARD: Account = { ...CURRENT, id: 'acc-card', name: 'Synthetic Card', type: 'credit' };

/** A linked card payment that is a different sum every month, newest first: 410 is the latest. */
const cardPayments = (): Transaction[] => {
  const amounts = [410, 380, 455, 300, 520, 395];
  return sixMonths((date, i) => [
    { id: `cp-out-${i}`, accountId: CURRENT.id, description: 'CARD PAYMENT', amount: -amounts[i],
      date, type: 'transfer', category: '', linkedTransferId: `cp-in-${i}` },
    { id: `cp-in-${i}`, accountId: CARD.id, description: 'CARD PAYMENT', amount: amounts[i],
      date, type: 'transfer', category: '', linkedTransferId: `cp-out-${i}` },
  ]);
};

/** A bill the user vouched for whose amount varies, newest first: 40 is the latest. */
const energyBills = (): Transaction[] => {
  const amounts = [40, 55, 47, 61, 52, 58];
  return sixMonths((date, i) => [{
    id: `en-${i}`, accountId: CURRENT.id, description: 'ENERGY CO', amount: -amounts[i],
    date, type: 'expense', category: 'cat-x',
  }]);
};

const renderReport = (dismissals: SuggestionDismissal[] = [], extra: Transaction[] = []): void => {
  __setAppContextValue({
    accounts: [CURRENT, SAVER, CARD],
    transactions: [...ledger(), ...extra],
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

describe('Recurring Payments: one figure for a varying pattern (owner, 3 Dec 2026)', () => {
  it('a card payment shows the forecast median of its last six, not its latest payment', () => {
    // 300 380 395 410 455 520: the median is (395 + 410) / 2 = 402.50. The
    // latest payment, 410, is what the row used to show.
    renderReport([], cardPayments());
    const transfers = screen.getByRole('region', { name: /Regular transfers between your accounts/ });
    const row = within(transfers).getAllByRole('listitem').find(li => li.textContent?.includes('CARD PAYMENT'));
    expect(row).toHaveTextContent('about £402.50 monthly');
    expect(row).not.toHaveTextContent('£410.00');
  });

  it('a varying bill the user vouched for shows the median, and its yearly figure is the median at its rhythm', () => {
    // 40 47 52 55 58 61: the median is 53.50, twelve times a year is 642.00.
    renderReport([confirmedOn(CURRENT.id, 'out', 'ENERGY CO')], energyBills());
    const row = screen.getAllByRole('listitem').find(li => li.textContent?.includes('ENERGY CO'));
    expect(row).toHaveTextContent('about £53.50 monthly');
    expect(row).toHaveTextContent('£642.00 a year');
    // ...and the committed figure counts that, beside the £120 subscription.
    expect(screen.getByText('Committed each year').parentElement).toHaveTextContent('£762.00');
  });
});
