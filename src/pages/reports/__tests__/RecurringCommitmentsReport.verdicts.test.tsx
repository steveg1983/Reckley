import React from 'react';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, fireEvent, waitFor, within, cleanup } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { PreferencesProvider } from '../../../contexts/PreferencesContext';
import { ToastProvider } from '../../../contexts/ToastContext';
import { __setAppContextValue, __resetAppContextValue } from '../../../test/mocks/AppContextSupabase';
import RecurringCommitmentsReport from '../RecurringCommitmentsReport';
import { recurringAnswerKey } from '../../../utils/suggestionDismissals';
import { normalisePayeeKey } from '../../../utils/recurringDetection';
import type { Account, SuggestionDismissal, Transaction } from '../../../types';

/**
 * The two verdicts, end to end (Design handover 17 Aug §5): Confirm and
 * Not-recurring write through the seam's one dismissSuggestion door, a
 * dismissed pattern moves to a recoverable band rather than vanishing, and
 * one verdict withdraws the other. Every payee and figure invented — the
 * repo is public.
 */

const ACCOUNT: Account = {
  id: 'acc-rec', name: 'Synthetic Current', type: 'current', balance: 0,
  currency: 'GBP', lastUpdated: new Date(), openingBalance: 0, isActive: true,
};

/** Six monthly payments, the most recent ten days ago — alive and detectable. */
const monthlyHistory = (): Transaction[] => {
  const now = new Date();
  return Array.from({ length: 6 }, (_, i) => {
    const date = new Date(now.getFullYear(), now.getMonth() - i, now.getDate() - 10);
    return {
      id: `rec-${i}`,
      accountId: ACCOUNT.id,
      description: 'FLIXWATCH.COM',
      amount: -7.99,
      date,
      type: 'expense' as const,
      category: 'cat-x',
    };
  });
};

const ANSWER_KEY = recurringAnswerKey(ACCOUNT.id, 'out', normalisePayeeKey('FLIXWATCH.COM'));

const verdictRow = (kind: 'recurring-confirmed' | 'recurring-not'): SuggestionDismissal => ({
  id: `dis-${kind}`,
  kind,
  subjectKey: ANSWER_KEY,
  subjectIds: [],
  dismissedAt: new Date(),
});

const dismissSuggestion = vi.fn(async () => {});
const restoreSuggestion = vi.fn(async () => {});
const refreshSuggestionDismissals = vi.fn(async () => {});

const renderReport = (dismissals: SuggestionDismissal[] = []): void => {
  __setAppContextValue({
    accounts: [ACCOUNT],
    transactions: monthlyHistory(),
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

beforeEach(() => {
  localStorage.clear();
  dismissSuggestion.mockClear();
  restoreSuggestion.mockClear();
  refreshSuggestionDismissals.mockClear();
});

afterEach(() => {
  __resetAppContextValue();
});

describe('Recurring commitments — the verdicts must be ASKED FOR', () => {
  it('requests the lazy-loaded verdicts when they have never been loaded', async () => {
    /*
     * THE REGRESSION THAT SHIPPED. The context loads suggestion dismissals
     * "when a sweep opens, not at boot" — status starts 'idle'. This page
     * gated its Confirm controls on status 'ready' and never asked for the
     * load, so in production the whole verdict pipeline was invisible
     * (owner, 18 Aug: "Where do I 'approve' the recurring payment?"). Every
     * test mocked 'ready', which is how it slipped. This one starts at
     * 'idle', as production does.
     */
    __setAppContextValue({
      accounts: [ACCOUNT],
      transactions: monthlyHistory(),
      isLoading: false,
      suggestionDismissals: [],
      suggestionDismissalsStatus: 'idle',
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

    await waitFor(() => {
      expect(refreshSuggestionDismissals).toHaveBeenCalled();
    });
  });
});

describe('Recurring commitments — the two verdicts', () => {
  it('Confirm records the verdict against the pattern, not any row of it', async () => {
    renderReport();

    fireEvent.click(screen.getByRole('button', { name: 'Confirm' }));

    await waitFor(() => {
      expect(dismissSuggestion).toHaveBeenCalledWith('recurring-confirmed', ANSWER_KEY, []);
    });
    // The key carries a remappable account segment and an id-proof pattern
    // segment — the restore-path contract the migration's verification pins.
    expect(ANSWER_KEY).toMatch(/^account:acc-rec\|recurring:out:/);
    expect(restoreSuggestion).not.toHaveBeenCalled();
  });

  it('a confirmed pattern says so quietly, and Undo withdraws it', async () => {
    renderReport([verdictRow('recurring-confirmed')]);

    expect(screen.getByText('Confirmed')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Confirm' })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    await waitFor(() => {
      expect(restoreSuggestion).toHaveBeenCalledWith('recurring-confirmed', ANSWER_KEY);
    });
  });

  it('Not recurring moves the pattern to a recoverable band and out of every total', async () => {
    renderReport([verdictRow('recurring-not')]);

    // Out of the audit: no Monthly band, and the filtered-empty sentence
    // names the count and the reason rather than pretending an empty ledger.
    expect(screen.queryByRole('heading', { name: /Monthly/ })).not.toBeInTheDocument();
    expect(screen.getByText(/marked not recurring/)).toBeInTheDocument();

    // …but never gone: the band lists it with a Restore.
    const band = screen.getByText('Not recurring').closest('details');
    expect(band).not.toBeNull();
    expect(within(band as HTMLElement).getByText('FLIXWATCH.COM')).toBeInTheDocument();

    fireEvent.click(within(band as HTMLElement).getByRole('button', { name: 'Restore' }));
    await waitFor(() => {
      expect(restoreSuggestion).toHaveBeenCalledWith('recurring-not', ANSWER_KEY);
    });
  });

  it('the verdict controls are real buttons, and they look like controls', () => {
    /*
     * Owner, 29 Aug: "The 'confirm' or 'non recurring' buttons are hard to
     * see as they are the same colour and size as the text around them."
     * They were text-coloured links in the row's 12px grey run, divided by a
     * middle dot. What follows pins the shape of the fix rather than an exact
     * palette: both verdicts are reachable BY ROLE, they carry the app's two
     * button idioms — the primary-action token pair for the row's primary
     * decision, the bordered secondary for its quieter alternative — and the
     * middle dot is gone, because two buttons separate themselves.
     */
    renderReport();

    const confirm = screen.getByRole('button', { name: 'Confirm' });
    const notRecurring = screen.getByRole('button', { name: 'Not recurring' });

    expect(confirm).toHaveClass('bg-primary-action', 'text-on-primary-action');
    expect(notRecurring).toHaveClass('border', 'border-gray-300');
    // The quieter one must NOT wear the fill: the split is what makes the
    // primary decision readable at a glance.
    expect(notRecurring).not.toHaveClass('bg-primary-action');

    // Neither is a warning. This page reserves the hues for things needing
    // attention, and a routine decision about a correct detection is not one.
    for (const control of [confirm, notRecurring]) {
      expect(control.className).not.toMatch(/amber|red|green|yellow/);
    }

    // The separator is the gap between the buttons, not a character.
    const actions = confirm.parentElement as HTMLElement;
    expect(actions).toContainElement(notRecurring);
    expect(actions.textContent).not.toContain('\u00b7');
  });

  it('Undo and Restore are buttons in the same quiet idiom', () => {
    /*
     * A confirmed row swaps the pair for a STATE plus one action: "Confirmed"
     * stays text because it is not clickable, and only Undo becomes a
     * control. Restore, the way back out of a mis-tap in the foot band, wears
     * the same idiom — the escape hatch should not be harder to spot than the
     * mistake was to make.
     */
    renderReport([verdictRow('recurring-confirmed')]);

    // The state is text, not a control.
    expect(screen.getByText('Confirmed').tagName).not.toBe('BUTTON');
    expect(screen.queryByRole('button', { name: 'Confirmed' })).not.toBeInTheDocument();

    const undo = screen.getByRole('button', { name: 'Undo' });
    expect(undo).toHaveClass('border', 'border-gray-300');
    expect(undo).not.toHaveClass('bg-primary-action');

    cleanup();
    renderReport([verdictRow('recurring-not')]);
    const band = screen.getByText('Not recurring').closest('details') as HTMLElement;
    const restore = within(band).getByRole('button', { name: 'Restore' });
    expect(restore).toHaveClass('border', 'border-gray-300');
  });

  it('giving the opposite verdict withdraws the standing one first', async () => {
    renderReport([verdictRow('recurring-confirmed')]);

    // A confirmed pattern shows no "Not recurring" control — Undo first is
    // the deliberate single path, so the stored state can never say
    // "confirmed AND a coincidence". This pins the guard from the other
    // side: the only way to reverse is through Undo.
    expect(screen.queryByRole('button', { name: 'Not recurring' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Undo' })).toBeInTheDocument();
  });
});

describe('Recurring commitments — on a phone', () => {
  const originalMatchMedia = window.matchMedia;
  beforeEach(() => {
    window.matchMedia = (query: string) => ({
      ...originalMatchMedia(query),
      matches: query.includes('767.98px'),
    });
  });
  afterEach(() => { window.matchMedia = originalMatchMedia; });

  it('keeps the history and Undo behind the dots, and the press keeps its focus', async () => {
    renderReport([verdictRow('recurring-confirmed')]);

    expect(screen.getByText(/^Next .* monthly$/)).toBeInTheDocument();
    expect(screen.queryByText(/payments since/)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Undo' })).not.toBeInTheDocument();

    const dots = screen.getByRole('button', { name: 'Details of FLIXWATCH.COM' });
    dots.focus();
    fireEvent.click(dots);
    expect(dots).toHaveAttribute('aria-expanded', 'true');
    expect(dots).toHaveFocus();
    expect(screen.getByText(/payments since/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    await waitFor(() => {
      expect(restoreSuggestion).toHaveBeenCalledWith('recurring-confirmed', ANSWER_KEY);
    });
  });

  it('asks about an unanswered payment without being opened', () => {
    renderReport();
    expect(screen.getByRole('button', { name: 'Confirm' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Not recurring' })).toBeInTheDocument();
  });

  it('puts sorting and grouping behind More, with the search still showing', () => {
    renderReport();
    expect(screen.getByLabelText('Search recurring payments')).toBeInTheDocument();
    expect(screen.queryByLabelText('Sort')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /^More/ }));
    expect(screen.getByLabelText('Sort')).toBeInTheDocument();
    expect(screen.getByLabelText('Group')).toBeInTheDocument();
  });
});
