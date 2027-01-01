/**
 * The Accounts list's "To Review" column.
 *
 * The owner asked for the size of the job to be visible from outside the
 * account: the three figures that were there (Bank Bal / Account Bal /
 * Unreconciled) shift left and a To Review column joins them, "showing each
 * account's unreviewed count at a glance", with "zero rendering as a quiet 0
 * like Unreconciled does".
 *
 * That last clause is why the two counters in this feature disagree about zero,
 * and the disagreement is deliberate: this is a COLUMN, and a blank cell in a
 * column of figures reads as "not known" rather than "none". The register's own
 * counter is chrome, and there absence is the message. Both are tested, in
 * their own files, so neither can be "tidied" into matching the other by
 * somebody who has only seen one.
 *
 * Every name and figure below is invented: this repo is public.
 */

import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { render, screen, within, fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { PreferencesProvider } from '../../contexts/PreferencesContext';
import { ToastProvider } from '../../contexts/ToastContext';
import Accounts from '../Accounts';
import { __setAppContextValue, __resetAppContextValue } from '../../test/mocks/AppContextSupabase';
import type { Account, Transaction } from '../../types';

const NATWEST: Account = {
  id: 'acc-natwest', name: 'Synthetic Natwest', type: 'current', balance: 0,
  currency: 'GBP', institution: 'Natwest', lastUpdated: new Date('2026-01-01'),
  openingBalance: 0, isActive: true,
};

const MONZO: Account = {
  id: 'acc-monzo', name: 'Synthetic Monzo', type: 'current', balance: 0,
  currency: 'GBP', institution: 'Monzo', lastUpdated: new Date('2026-01-01'),
  openingBalance: 0, isActive: true,
};

const row = (id: string, accountId: string, over: Partial<Transaction> = {}): Transaction => ({
  id,
  accountId,
  date: new Date('2026-05-04'),
  amount: -9.99,
  description: `Synthetic ${id}`,
  category: 'det-sundries',
  type: 'expense',
  // Reviewed AND reconciled unless a test says otherwise, so the Unreconciled
  // column beside this one stays out of the way of what is being measured.
  cleared: true,
  ...over,
});

const renderAccounts = () =>
  render(
    <MemoryRouter initialEntries={['/accounts']}>
      <PreferencesProvider>
        <ToastProvider>
          <Accounts />
        </ToastProvider>
      </PreferencesProvider>
    </MemoryRouter>
  );

/**
 * The card for one account: the SMALLEST ancestor of its heading that also
 * carries the stat columns.
 *
 * Climbed rather than selected by class, so the helper does not have to know
 * the card's markup, and stopped at the FIRST ancestor that has the columns —
 * one step further up is the group, which has every other account's columns
 * too and would make every assertion below ambiguous.
 */
const card = (name: string): HTMLElement => {
  let node: HTMLElement | null = screen.getByRole('heading', { level: 3, name }).parentElement;
  while (node && within(node).queryAllByText('To Review').length === 0) {
    node = node.parentElement;
  }
  if (!node) throw new Error(`no account card carrying the stat columns for "${name}"`);
  return node;
};

/** The figure under a stat column's label, inside one account's card. */
const stat = (accountName: string, label: string): string => {
  const labelNode = within(card(accountName)).getByText(label);
  const value = labelNode.nextElementSibling;
  if (!(value instanceof HTMLElement)) throw new Error(`"${label}" has no figure under it`);
  return value.textContent ?? '';
};

beforeEach(() => {
  localStorage.clear();
});

afterEach(() => {
  __resetAppContextValue();
});

describe('Accounts list — the To Review column', () => {
  it('shows each account its own count, rolled up from the ledger', async () => {
    __setAppContextValue({
      accounts: [NATWEST, MONZO],
      transactions: [
        row('t1', NATWEST.id, { needsReview: true }),
        row('t2', NATWEST.id, { needsReview: true }),
        row('t3', NATWEST.id, { needsReview: false }),
        row('t4', MONZO.id, { needsReview: true }),
        // No flag at all — a pre-migration row. Reads as reviewed.
        row('t5', MONZO.id),
      ],
      isLoading: false,
    });

    renderAccounts();
    await screen.findByRole('heading', { level: 3, name: 'Synthetic Natwest' });

    expect(stat('Synthetic Natwest', 'To Review')).toBe('2');
    expect(stat('Synthetic Monzo', 'To Review')).toBe('1');
  });

  it('shows a quiet 0 when an account has nothing waiting', async () => {
    __setAppContextValue({
      accounts: [NATWEST],
      transactions: [row('t1', NATWEST.id, { needsReview: false })],
      isLoading: false,
    });

    renderAccounts();
    await screen.findByRole('heading', { level: 3, name: 'Synthetic Natwest' });

    // A 0, not a blank: the column beside it has said 0 the same way since the
    // page was built, and a hole in a column of figures reads as "unknown".
    expect(stat('Synthetic Natwest', 'To Review')).toBe('0');
    expect(stat('Synthetic Natwest', 'Unreconciled')).toBe('0');
  });

  it('keeps the three figures that were already there', async () => {
    // The new column took its room from the space before the buttons, not from
    // one of these. Losing a balance to gain a counter would be a bad trade.
    __setAppContextValue({
      accounts: [{ ...NATWEST, bankBalance: 250 }],
      transactions: [row('t1', NATWEST.id, { needsReview: true })],
      isLoading: false,
    });

    renderAccounts();
    await screen.findByRole('heading', { level: 3, name: 'Synthetic Natwest' });

    const columns = card('Synthetic Natwest');
    expect(within(columns).getByText('Bank Bal')).toBeInTheDocument();
    expect(within(columns).getByText('Account Bal')).toBeInTheDocument();
    expect(within(columns).getByText('Unreconciled')).toBeInTheDocument();
    expect(within(columns).getByText('To Review')).toBeInTheDocument();
  });

  it('reads legibly while there is work and recedes when there is none — and the zero is never the louder of the two', async () => {
    __setAppContextValue({
      accounts: [NATWEST, MONZO],
      transactions: [
        row('t1', NATWEST.id, { needsReview: true }),
        row('t2', MONZO.id, { needsReview: false }),
      ],
      isLoading: false,
    });

    renderAccounts();
    await screen.findByRole('heading', { level: 3, name: 'Synthetic Natwest' });

    /*
     * `.firstElementChild` because the figure now sits inside a fixed-height
     * LINE BOX rather than being the label's immediate sibling — see
     * CELL_FIGURE_LINE_CLASS in AccountRowColumns, which exists so that a cell
     * showing a 24px disc stays level with cells showing 20px text.
     *
     * Worth stepping into rather than loosening: `clear` below asserts what the
     * class does NOT contain, and a bare wrapper satisfies that trivially. Left
     * pointing at the wrapper, half of this test would have gone on passing
     * while measuring nothing at all.
     */
    const figure = (name: string): Element | null | undefined =>
      within(card(name)).getByText('To Review').nextElementSibling?.firstElementChild;

    const waiting = figure('Synthetic Natwest');
    const clear = figure('Synthetic Monzo');
    /*
     * The working state was `text-slate-600` at the same size and weight as the
     * zero until 2026-08-13, when the owner reported the consequence: "I miss
     * them because when there are these things to do, they dont stand out vs
     * all the other accounts with zero's." Two steps on the grey ramp is not a
     * difference you can find down 130 rows.
     *
     * Near-black and bold was the second attempt and drew "BETTER BUT IT NEEDS
     * TO STAND OUT MORE". Both attempts were text competing with text; a filled
     * navy pill breaks the rhythm instead. See AccountCountCell.test.tsx.
     */
    // The literal navy, not bg-primary — that class carries an !important
    // which would beat the pill's dark-mode flip (16 August).
    expect(waiting?.className).toContain('bg-[#1a2332]');
    expect(waiting?.className).toContain('rounded-full');
    expect(waiting?.className).toContain('font-bold');
    // NOT the app's link blue, which is what a zero wore until this was
    // corrected — de-ambering the working state had left the count with
    // NOTHING to do as the loudest figure on the row. Colour marks what needs
    // attention (ruling A's own argument) and a zero needs nothing.
    expect(clear?.className).not.toContain('text-blue-600');
    expect(clear?.className).toContain('text-gray-400');
    expect(clear?.className).toContain('font-normal');
  });
});

describe('the phone’s More drawer folds away only what needs no attention', () => {
  // "They could easily miss that there are things that need their attention"
  // (owner, 21 Aug): so the buttons that name work are outside the drawer, and
  // the drawer can stay shut. jsdom has no widths, so what is pinned is the
  // phone half of each class.
  const moreButton = (): HTMLElement =>
    screen.getByRole('button', { name: /More controls/ });
  const panelHolding = (name: RegExp): HTMLElement => {
    const panel = screen.getByRole('button', { name }).closest<HTMLElement>('[id]');
    if (!panel) throw new Error(`No panel holds ${String(name)}`);
    return panel;
  };
  const show = async (needsReview: boolean): Promise<void> => {
    __setAppContextValue({
      accounts: [NATWEST],
      transactions: [row('t1', NATWEST.id, { needsReview })],
      isLoading: false,
    });
    renderAccounts();
    await screen.findByRole('heading', { level: 3, name: 'Synthetic Natwest' });
  };

  it('keeps the review button in view while the drawer is shut', async () => {
    await show(true);

    expect(moreButton()).toHaveAttribute('aria-expanded', 'false');
    expect(panelHolding(/^Review 1 transaction$/)).not.toHaveClass('hidden');
  });

  it('folds grouping and sorting away until asked', async () => {
    await show(true);

    expect(panelHolding(/^Institution$/)).toHaveClass('hidden');
    expect(panelHolding(/^Name A–Z$/)).toHaveClass('hidden');

    fireEvent.click(moreButton());

    expect(moreButton()).toHaveAttribute('aria-expanded', 'true');
    expect(panelHolding(/^Institution$/)).not.toHaveClass('hidden');
    expect(panelHolding(/^Name A–Z$/)).not.toHaveClass('hidden');
  });
});

describe('an account’s buttons on a phone', () => {
  const width = window.matchMedia;
  beforeEach(() => {
    window.matchMedia = (query) => ({ ...width(query), matches: query.includes('639.98px') });
  });
  afterEach(() => {
    window.matchMedia = width;
  });

  it('opens one account’s buttons at a time, from its own dots', async () => {
    __setAppContextValue({ accounts: [NATWEST, MONZO], transactions: [], isLoading: false });
    renderAccounts();
    await screen.findByRole('heading', { level: 3, name: 'Synthetic Natwest' });

    const dots = (name: string): HTMLElement => screen.getByRole('button', { name: `Buttons for ${name}` });
    const strip = (name: string): HTMLElement | null =>
      document.getElementById(dots(name).getAttribute('aria-controls') ?? '');

    expect(strip('Synthetic Natwest')).toHaveClass('hidden');

    fireEvent.click(dots('Synthetic Natwest'));
    expect(strip('Synthetic Natwest')).not.toHaveClass('hidden');
    expect(within(card('Synthetic Natwest')).getByTitle('Account settings for Synthetic Natwest')).toBeInTheDocument();

    fireEvent.click(dots('Synthetic Monzo'));
    expect(strip('Synthetic Natwest')).toHaveClass('hidden');
    expect(strip('Synthetic Monzo')).not.toHaveClass('hidden');
  });

  it('shows them all from the switch in More, and the dots go', async () => {
    __setAppContextValue({ accounts: [NATWEST], transactions: [], isLoading: false });
    renderAccounts();
    await screen.findByRole('heading', { level: 3, name: 'Synthetic Natwest' });

    fireEvent.click(screen.getByRole('button', { name: 'Show account buttons' }));
    expect(screen.queryByRole('button', { name: 'Buttons for Synthetic Natwest' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Hide account buttons' })).toBeInTheDocument();
  });
});

describe('Accounts list — arriving back mid-round (?focus=review)', () => {
  const renderWithSearch = (search: string) =>
    render(
      <MemoryRouter initialEntries={[`/accounts${search}`]}>
        <PreferencesProvider>
          <ToastProvider>
            <Accounts />
          </ToastProvider>
        </PreferencesProvider>
      </MemoryRouter>
    );

  it('resumes the review focus while accounts still carry work', async () => {
    __setAppContextValue({
      accounts: [NATWEST, MONZO],
      transactions: [
        row('t1', NATWEST.id, { needsReview: true }),
        row('t2', MONZO.id, { needsReview: false }),
      ],
      isLoading: false,
    });

    renderWithSearch('?focus=review');
    // The focused list: only the account with arrivals, and the way out named.
    await screen.findByRole('button', { name: /Showing to review — show all/ });
    expect(screen.getByRole('heading', { level: 3, name: 'Synthetic Natwest' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { level: 3, name: 'Synthetic Monzo' })).not.toBeInTheDocument();
  });

  it('with nothing left to review anywhere, the round is over — the ordinary page', async () => {
    __setAppContextValue({
      accounts: [NATWEST, MONZO],
      transactions: [
        row('t1', NATWEST.id, { needsReview: false }),
        row('t2', MONZO.id, { needsReview: false }),
      ],
      isLoading: false,
    });

    renderWithSearch('?focus=review');
    await screen.findByRole('heading', { level: 3, name: 'Synthetic Natwest' });
    // Both accounts show; no focus chrome claims a filter is on.
    expect(screen.getByRole('heading', { level: 3, name: 'Synthetic Monzo' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Showing to review — show all/ })).not.toBeInTheDocument();
  });
});
