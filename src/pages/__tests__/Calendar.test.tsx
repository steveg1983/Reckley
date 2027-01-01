import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import Calendar from '../Calendar';

// Mock the app context
vi.mock('../../contexts/AppContextSupabase', () => ({
  useApp: () => ({
    transactions: [
      { id: '1', date: new Date(), amount: -50, type: 'expense', description: 'Test expense', accountId: 'acc1', category: 'Food' },
      { id: '2', date: new Date(), amount: 200, type: 'income', description: 'Test income', accountId: 'acc1', category: 'Salary' },
      // No category at all: the week view must NAME this remainder rather
      // than fold it into a figure that would then claim to be complete.
      { id: '3', date: new Date(), amount: -12.5, type: 'expense', description: 'Unfiled expense', accountId: 'acc1', category: '' },
    ],
    accounts: [
      { id: 'acc1', name: 'Test Account', type: 'current', balance: 1000, openingBalance: 1000 },
    ],
    // The Income/Expenditure tiles run computeIncomeExpense, which needs both.
    transactionSplits: [],
    categories: [
      { id: 'Food', name: 'Food', type: 'expense', level: 'detail' },
      { id: 'Salary', name: 'Salary', type: 'income', level: 'detail' },
    ],
    // The forward panel reads the recurring verdicts; none here, so it shows
    // its "nothing confirmed yet" line.
    suggestionDismissals: [],
  }),
}));

// The real editor is exercised in its own suites; here only the WIRING is
// under test — that a clicked row opens it over that row.
vi.mock('../../components/EditTransactionModal', () => ({
  default: ({ transaction }: { transaction: { id: string } }) => (
    <div data-testid="edit-modal">{transaction.id}</div>
  ),
}));

// Mock currency hook
vi.mock('../../hooks/useCurrencyDecimal', () => ({
  useCurrencyDecimal: () => ({
    formatCurrency: (amount: number) =>
      Number(amount) < 0
        ? `(£${Math.abs(Number(amount)).toFixed(2)})`
        : `£${Number(amount).toFixed(2)}`,
  }),
}));

describe('Calendar', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('renders the calendar page with title', () => {
    render(
      <MemoryRouter>
        <Calendar />
      </MemoryRouter>
    );
    expect(screen.getByText('Calendar')).toBeInTheDocument();
  });

  it('shows the forward panel gated on CONFIRMED patterns, with the way to confirm', () => {
    render(
      <MemoryRouter>
        <Calendar />
      </MemoryRouter>
    );

    // No verdicts in the mock, so the panel states its gate rather than
    // projecting the app's unconfirmed opinions onto future days (§5).
    expect(screen.getByText('Due in the next 30 days')).toBeInTheDocument();
    expect(screen.getByText(/Nothing confirmed yet/)).toBeInTheDocument();
    // Its own page under Plan since 18 Aug, not a report in the gallery.
    expect(screen.getByRole('link', { name: /What I’m committed to/ }))
      .toHaveAttribute('href', '/recurring-payments');
    expect(screen.getByRole('link', { name: 'Recurring Payments' }))
      .toHaveAttribute('href', '/recurring-payments');
  });

  it('renders day headers', () => {
    render(
      <MemoryRouter>
        <Calendar />
      </MemoryRouter>
    );
    expect(screen.getByText('Sun')).toBeInTheDocument();
    expect(screen.getByText('Mon')).toBeInTheDocument();
    expect(screen.getByText('Fri')).toBeInTheDocument();
    expect(screen.getByText('Sat')).toBeInTheDocument();
  });

  it('renders month navigation', () => {
    render(
      <MemoryRouter>
        <Calendar />
      </MemoryRouter>
    );
    expect(screen.getByText('Today')).toBeInTheDocument();
    expect(screen.getByLabelText('Previous month')).toBeInTheDocument();
    expect(screen.getByLabelText('Next month')).toBeInTheDocument();
  });

  it('renders month summary stats', () => {
    render(
      <MemoryRouter>
        <Calendar />
      </MemoryRouter>
    );
    // OVERRULED 18 Aug (owner): the day CELLS stay a cash-movement ledger,
    // but the month's headline tiles now speak Income/Expenditure — computed
    // through utils/incomeExpense (transfers and revaluations excluded) —
    // because a month whose "Money in" included transfers between his own
    // accounts read as earnings that never happened.
    expect(screen.getByText('Income')).toBeInTheDocument();
    expect(screen.getByText('Expenditure')).toBeInTheDocument();
    expect(screen.getByText('Net')).toBeInTheDocument();
    expect(screen.getByText('Transactions')).toBeInTheDocument();
  });

  it('a summary tile drills into the transactions that make up its figure', () => {
    render(
      <MemoryRouter>
        <Calendar />
      </MemoryRouter>
    );

    // The Income tile is CLICKABLE (owner, 19 Aug) and opens the same drill
    // the day cells open: categories first, then one category's rows, then
    // the real editor.
    fireEvent.click(screen.getByRole('button', { name: 'Income £200.00' }));
    expect(screen.getByText(/^Income — /)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Salary/ }));
    fireEvent.click(screen.getByRole('button', { name: /Test income/ }));
    expect(screen.getByTestId('edit-modal')).toHaveTextContent('2');
  });

  it('the Expenditure drill sums to the tile — the unfiled row is not in the figure, so not in the list', () => {
    render(
      <MemoryRouter>
        <Calendar />
      </MemoryRouter>
    );

    // The tile reads £50.00 (computeIncomeExpense counts only classified
    // expense rows); its decomposition must sum to exactly that, so the
    // £12.50 unfiled row — absent from the figure — is absent from the list.
    fireEvent.click(screen.getByRole('button', { name: 'Expenditure (£50.00)' }));
    expect(screen.getByText(/^Expenditure — /)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Food/ })).toBeInTheDocument();
    expect(screen.queryByText('Unfiled expense')).not.toBeInTheDocument();
    expect(screen.queryByText(/Uncategorised/)).not.toBeInTheDocument();
  });

  it('the Net drill shows both directions, signed', () => {
    render(
      <MemoryRouter>
        <Calendar />
      </MemoryRouter>
    );

    fireEvent.click(screen.getByRole('button', { name: 'Net £150.00' }));
    expect(screen.getByText(/^Net — /)).toBeInTheDocument();
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText('+£200.00')).toBeInTheDocument();
    expect(within(dialog).getByText('(£50.00)')).toBeInTheDocument();
  });

  it('navigates to previous month', () => {
    render(
      <MemoryRouter>
        <Calendar />
      </MemoryRouter>
    );
    const prevButton = screen.getByLabelText('Previous month');
    fireEvent.click(prevButton);
    // Should not crash — month display should change
  });

  it('navigates to next month', () => {
    render(
      <MemoryRouter>
        <Calendar />
      </MemoryRouter>
    );
    const nextButton = screen.getByLabelText('Next month');
    fireEvent.click(nextButton);
    // Should not crash
  });

  it('renders the calendar without ARIA grid semantics', () => {
    // role="grid" was removed deliberately: ARIA grid demands a strict
    // grid>row>gridcell tree plus arrow-key navigation, which this CSS-grid
    // month view never implemented (axe flagged aria-required-children).
    // Days with transactions are reachable buttons instead.
    render(
      <MemoryRouter>
        <Calendar />
      </MemoryRouter>
    );
    expect(screen.queryByRole('grid')).not.toBeInTheDocument();
    expect(screen.getByLabelText('Financial calendar')).toBeInTheDocument();
  });
});

/**
 * WEEK / MONTH / YEAR (owner, 19 Aug: Apple-style buttons beside Today; the
 * figures above follow whichever stretch is on screen, and the arrows step
 * by the view's own unit).
 */
describe('Calendar — the three views', () => {
  const renderCalendar = (initialPath = '/calendar') =>
    render(
      <MemoryRouter initialEntries={[initialPath]}>
        <Calendar />
      </MemoryRouter>
    );

  it('offers Week, Month and Year beside Today, with Month pressed by default', () => {
    renderCalendar();

    const group = screen.getByRole('group', { name: 'Calendar view' });
    expect(group).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Month' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: 'Week' })).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByRole('button', { name: 'Year' })).toHaveAttribute('aria-pressed', 'false');
  });

  it('week view shows the week BY CATEGORY, split income from expenditure, naming the unfiled', () => {
    renderCalendar();

    fireEvent.click(screen.getByRole('button', { name: 'Week' }));

    // The month grid is gone; the category split is here.
    expect(screen.queryByLabelText('Financial calendar')).not.toBeInTheDocument();
    const split = within(screen.getByLabelText('Week by category'));
    // Resolved categories read as the register reads them…
    expect(split.getByText('Salary')).toBeInTheDocument();
    expect(split.getByText('Food')).toBeInTheDocument();
    expect(split.getByText('+£200.00')).toBeInTheDocument();
    expect(split.getByText('(£50.00)')).toBeInTheDocument();
    // …and the unfiled remainder is NAMED, never silently folded in.
    expect(split.getByText('Uncategorised — not yet filed')).toBeInTheDocument();
    expect(split.getByText('(£12.50)')).toBeInTheDocument();

    // The arrows now step by the week.
    expect(screen.getByLabelText('Previous week')).toBeInTheDocument();
    expect(screen.getByLabelText('Next week')).toBeInTheDocument();
  });

  it('the tiles follow the visible window — stepping back a week changes the figures', () => {
    renderCalendar('/calendar?view=week');

    // This week holds the mock's rows…
    expect(within(screen.getByLabelText('Week by category')).getByText('+£200.00')).toBeInTheDocument();

    fireEvent.click(screen.getByLabelText('Previous week'));

    // …last week holds nothing, and the split says so honestly.
    expect(screen.getByText('No income recorded this week.')).toBeInTheDocument();
    expect(screen.getByText('No expenditure recorded this week.')).toBeInTheDocument();
  });

  it('year view shows twelve months, and a month is a door into its month view', () => {
    renderCalendar();

    fireEvent.click(screen.getByRole('button', { name: 'Year' }));
    expect(screen.getByLabelText('Year by month')).toBeInTheDocument();
    expect(screen.getByLabelText('Previous year')).toBeInTheDocument();

    const currentYear = new Date().getFullYear();
    fireEvent.click(screen.getByRole('button', { name: `Open March ${currentYear}` }));

    // Landed in March's month view.
    expect(screen.getByRole('button', { name: 'Month' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByText(`March ${currentYear}`)).toBeInTheDocument();
    expect(screen.getByLabelText('Financial calendar')).toBeInTheDocument();
  });

  it('the view survives a refresh — it lives in the URL', () => {
    renderCalendar('/calendar?view=year');

    expect(screen.getByRole('button', { name: 'Year' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByLabelText('Year by month')).toBeInTheDocument();
  });
});

describe('Calendar — the day view and the drill', () => {
  const renderCalendar = (initialPath = '/calendar') =>
    render(
      <MemoryRouter initialEntries={[initialPath]}>
        <Calendar />
      </MemoryRouter>
    );

  it('day view lists each transaction, split, and a row opens the real editor', () => {
    renderCalendar('/calendar?view=day');

    const day = within(screen.getByLabelText('Day by transaction'));
    expect(day.getByText('Test income')).toBeInTheDocument();
    expect(day.getByText('Test expense')).toBeInTheDocument();
    // The unfiled row sits under its own NAMED heading, not dropped.
    expect(day.getByText('Uncategorised — not yet filed')).toBeInTheDocument();
    expect(day.getByText('Unfiled expense')).toBeInTheDocument();

    fireEvent.click(day.getByText('Test expense'));
    expect(screen.getByTestId('edit-modal')).toHaveTextContent('1');
  });

  it('a month cell’s money-out figure opens the drill: categories, then that category’s rows', () => {
    renderCalendar();

    const today = new Date().getDate();
    fireEvent.click(screen.getByLabelText(`Money out, day ${today} — what made it up`));

    // Level one — the categories that composed the figure, unfiled named.
    const dialog = within(screen.getByRole('dialog'));
    expect(dialog.getByText('Food')).toBeInTheDocument();
    expect(dialog.getByText('Uncategorised — not yet filed')).toBeInTheDocument();
    expect(dialog.getByText('(£50.00)')).toBeInTheDocument();

    // Level two — the category's own rows, each openable in the editor.
    fireEvent.click(dialog.getByText('Food'));
    expect(dialog.getByText('Test expense')).toBeInTheDocument();
    fireEvent.click(dialog.getByText('Test expense'));
    expect(screen.getByTestId('edit-modal')).toHaveTextContent('1');
  });

  it('the daily net-worth line is OFF by default and a toggle above the grid shows it', () => {
    // The preference persists in localStorage; start from nobody's choice.
    localStorage.clear();
    renderCalendar();

    // Off: no running-balance figure in the cells. Today's would read
    // £1137.50 — the £1,000 opening plus the day's +£200 − £50 − £12.50.
    expect(screen.queryByText('£1137.50')).not.toBeInTheDocument();

    fireEvent.click(screen.getByLabelText('Daily net worth'));
    expect(screen.getByText('£1137.50')).toBeInTheDocument();
  });
});

/**
 * CLICKING A DAY.
 *
 * This link had never worked. It pointed at `/transactions?dateFrom=…&dateTo=…`
 * and the global list read one parameter — `?account=` — so the day the user
 * clicked was thrown away and they arrived at the whole ledger. It now goes to
 * Find, which reads a range, shows it and offers a way to clear it.
 */
describe('Calendar — a day with movement in it', () => {
  function WhereAmI(): React.JSX.Element {
    const location = useLocation();
    return <div data-testid="landed">{`${location.pathname}${location.search}`}</div>;
  }

  it('opens that day in Find, with the range on the URL', () => {
    render(
      <MemoryRouter initialEntries={['/calendar']}>
        <Routes>
          <Route path="/calendar" element={<Calendar />} />
          <Route path="/find" element={<WhereAmI />} />
        </Routes>
      </MemoryRouter>
    );

    // The suite pins the clock to 20 January 2025, and both seeded rows are
    // dated "now" — so today is the day with movement in it.
    fireEvent.click(screen.getByRole('button', { name: 'Day 20, 3 transactions' }));

    expect(screen.getByTestId('landed'))
      .toHaveTextContent('/find?dateFrom=2025-01-20&dateTo=2025-01-20');
  });
});

describe('the calendar on a phone', () => {
  const original = window.matchMedia;
  beforeEach(() => {
    window.matchMedia = (query: string) => ({ ...original(query), matches: query.includes('639.98px') });
  });
  afterEach(() => {
    window.matchMedia = original;
  });
  const scrolled = vi.fn();
  const draw = (): void => {
    Element.prototype.scrollIntoView = scrolled;
    render(<MemoryRouter><Calendar /></MemoryRouter>);
  };

  it('puts the month before what is due, with a short figure in each day', () => {
    draw();
    const grid = screen.getByLabelText('Financial calendar');
    expect(grid.compareDocumentPosition(screen.getByText('Due in the next 30 days')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    const today = within(grid).getByRole('button', { name: /3 transactions, £200.00 in, £62.50 out/ });
    expect(today).toHaveTextContent('+200');
    expect(today).toHaveTextContent('(63)');
  });

  it('a day is one door, and opens that day on the same page', () => {
    draw();
    fireEvent.click(within(screen.getByLabelText('Financial calendar')).getByText('(63)'));
    expect(screen.getByLabelText('Day by transaction')).toBeInTheDocument();
    expect(screen.getByText('Test expense')).toBeInTheDocument();
    expect(scrolled).toHaveBeenCalled();
  });

  it('keeps how it is shown behind More', () => {
    draw();
    expect(screen.queryByText('Daily net worth')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /^More/ }));
    expect(screen.getByText('Daily net worth')).toBeInTheDocument();
  });
});
