import React from 'react';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { PreferencesProvider } from '../../contexts/PreferencesContext';
import { ToastProvider } from '../../contexts/ToastContext';
import { __setAppContextValue, __resetAppContextValue } from '../../test/mocks/AppContextSupabase';
import Forecast from '../Forecast';
import { recurringAnswerKey } from '../../utils/suggestionDismissals';
import { normalisePayeeKey } from '../../utils/recurringDetection';
import type { Account, Category, ForecastAdjustment, SuggestionDismissal, Transaction, TransactionSplit } from '../../types';
import { computeIncomeExpense } from '../../utils/incomeExpense';

// The SEAM, not a service. The page no longer reads the stored scenario
// (the balance forecast replaced the tab that counted it, 2 Dec 2026); the
// mock stays so a test below can prove it is not read.
const seam = vi.hoisted(() => ({
  listForecastAdjustments: vi.fn(async (): Promise<ForecastAdjustment[]> => []),
  // The Phase 0 mixed-currency disclosure asks for closed accounts too.
  listClosedAccounts: vi.fn(async () => []),
}));
vi.mock('@data', () => ({ dataPort: seam }));

/**
 * THE P&L (owner, 19 Aug): income above, expenditure below, a net figure
 * at the bottom; sections collapsible; the months hidden behind a toggle;
 * a choice of windows. The rules pinned here:
 *
 *  - the current part month is not in the last-12 window;
 *  - income sits ABOVE expenditure in the document, net below both;
 *  - a section collapses to its total, and the months toggle turns the
 *    list into a twelve-column table;
 *  - the Current tab is ACTUALS, whole — a forecast-exclusion verdict no
 *    longer thins it;
 *  - the average divides by the WINDOW's month count, not always 12;
 *  - the verdicts are lazy-loaded and this page ASKS (the #353 lesson).
 *
 * Every payee, category and figure invented — the repo is public.
 */

const ACCOUNT: Account = {
  id: 'acc-base', name: 'Synthetic Current', type: 'current', balance: 0,
  currency: 'GBP', lastUpdated: new Date(), openingBalance: 0, isActive: true,
};

const CATEGORIES: Category[] = [
  // Food lives under a GROUP — the P&L reads side > group > category.
  { id: 'grp-living', name: 'Living', type: 'expense', level: 'sub' },
  { id: 'cat-food', name: 'Food', type: 'expense', level: 'detail', parentId: 'grp-living' },
  // Salary has no parent: it stands at group level by itself.
  { id: 'cat-salary', name: 'Salary', type: 'income', level: 'detail' },
];

const now = new Date();
/** The 15th of each of the twelve complete months before this one. */
const monthAgo = (monthsBack: number): Date =>
  new Date(now.getFullYear(), now.getMonth() - monthsBack, 15);

const ONE_OFF_ID = 'txn-one-off';

const LEDGER: Transaction[] = [
  // Twelve months of £100 Food and £2,000 Salary.
  ...Array.from({ length: 12 }, (_, i): Transaction[] => ([
    {
      id: `food-${i}`, accountId: ACCOUNT.id, description: 'Grocer',
      amount: -100, date: monthAgo(i + 1), type: 'expense', category: 'cat-food',
    },
    {
      id: `pay-${i}`, accountId: ACCOUNT.id, description: 'Payroll',
      amount: 2000, date: monthAgo(i + 1), type: 'income', category: 'cat-salary',
    },
  ])).flat(),
  // A £5,000 unfiled one-off — the roof.
  {
    id: ONE_OFF_ID, accountId: ACCOUNT.id, description: 'Roof repair',
    amount: -5000, date: monthAgo(3), type: 'expense', category: '',
  },
  // A transfer: neither income nor spending, counted out loud.
  {
    id: 'txn-transfer', accountId: ACCOUNT.id, description: 'To savings',
    amount: -500, date: monthAgo(2), type: 'transfer', category: '',
  },
  // THIS month — outside the last-12 window by definition.
  {
    id: 'txn-current', accountId: ACCOUNT.id, description: 'Current month spend',
    amount: -999, date: new Date(now.getFullYear(), now.getMonth(), 2), type: 'expense', category: 'cat-food',
  },
];

const refreshSuggestionDismissals = vi.fn(async () => {});

const renderForecast = (
  dismissals: SuggestionDismissal[] = [],
  status: 'idle' | 'ready' = 'ready',
  transactions: Transaction[] = LEDGER,
  categories: Category[] = CATEGORIES
): void => {
  __setAppContextValue({
    accounts: [ACCOUNT],
    categories,
    transactions,
    isLoading: false,
    suggestionDismissals: dismissals,
    suggestionDismissalsStatus: status,
    refreshSuggestionDismissals,
  });
  render(
    <MemoryRouter>
      <PreferencesProvider>
        <ToastProvider>
          <Forecast />
        </ToastProvider>
      </PreferencesProvider>
    </MemoryRouter>
  );
};

const excludedVerdict: SuggestionDismissal = {
  id: 'dis-roof',
  kind: 'forecast-excluded',
  subjectKey: ONE_OFF_ID,
  subjectIds: [ONE_OFF_ID],
  dismissedAt: new Date(),
};

beforeEach(() => {
  localStorage.clear();
  refreshSuggestionDismissals.mockClear();
  seam.listForecastAdjustments.mockClear();
  seam.listForecastAdjustments.mockResolvedValue([]);
});

afterEach(() => {
  __resetAppContextValue();
});

describe('Forecast — the Current P&L', () => {
  it('reads income above expenditure with net below, over the last twelve complete months', () => {
    renderForecast();

    // Food: 12 × £100 — and NOT 13: the current month's £999 is outside the
    // window, or the figures would claim a typical month that never was. Its
    // GROUP heading and its side carry the same figure: side > group >
    // category, the way a P&L is set out.
    expect(screen.getByRole('button', { name: 'Living' })).toBeInTheDocument();
    expect(screen.getByText('Food')).toBeInTheDocument();
    expect(screen.getAllByText('(£1,200.00)')).toHaveLength(3);
    // Salary: the figure appears TWICE by construction, as the income side's
    // total and as its only category's — the two agreeing is the property.
    expect(screen.getAllByText('+£24,000.00')).toHaveLength(2);
    expect(screen.getAllByText('£2,000.00 a month')).toHaveLength(2);
    // The unfiled one-off is in neither total, and is listed apart; the
    // transfer is left out BY NAME.
    expect(screen.getByRole('heading', { name: 'Not in the figures above: no category yet' })).toBeInTheDocument();
    expect(screen.getByText('(£5,000.00)')).toBeInTheDocument();
    expect(screen.getByText(/\(1 in this stretch\)/)).toBeInTheDocument();

    // The P&L's shape: Income ABOVE Expenditure, net at the foot.
    const income = screen.getByRole('button', { name: 'Income' });
    const expenditure = screen.getByRole('button', { name: 'Expenditure' });
    expect(income.compareDocumentPosition(expenditure) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // Net = £24,000 − £1,200: named for its direction, worn the app's way.
    expect(screen.getByText('Net income')).toBeInTheDocument();
    expect(screen.getByText('+£22,800.00')).toBeInTheDocument();
    expect(screen.getByText('£1,900.00 a month')).toBeInTheDocument();

    // MOVED 22 Aug (Claude Design §10): the Budget-relationship promise left
    // the Actuals preamble — a disclaimer at the top of a page of history —
    // for the Forecast tab, beside the place a scenario would actually be
    // promoted. The Actuals side must NOT carry it; the tab's own spec below
    // asserts where it lives now.
    expect(screen.queryByText(/writes to your Budget/)).not.toBeInTheDocument();
  });

  it('a section heading collapses to its total; a category expands to its rows', () => {
    renderForecast();

    // Collapse Income: Salary's row goes, the side total stays.
    fireEvent.click(screen.getByRole('button', { name: 'Income' }));
    expect(screen.queryByText('Salary')).not.toBeInTheDocument();
    expect(screen.getAllByText('+£24,000.00')).toHaveLength(1);

    // A category drills to the rows its figure is the sum of.
    fireEvent.click(screen.getByRole('button', { name: /Money out, not yet filed/ }));
    expect(screen.getByText('Roof repair')).toBeInTheDocument();
  });

  it('a group heading hides and shows the categories below, keeping its subtotal', () => {
    renderForecast();

    fireEvent.click(screen.getByRole('button', { name: 'Living' }));
    expect(screen.queryByText('Food')).not.toBeInTheDocument();
    // The group's subtotal stands while its categories are folded away.
    expect(screen.getAllByText('(£1,200.00)')).toHaveLength(2);

    fireEvent.click(screen.getByRole('button', { name: 'Living' }));
    expect(screen.getByText('Food')).toBeInTheDocument();
  });

  it('sorts by value in either direction or by name — what is unfiled always beneath', () => {
    // Two groups a month back: Utilities (£900) outweighs Living (£100).
    renderForecast([], 'ready', [
      {
        id: 'txn-a', accountId: ACCOUNT.id, description: 'Grocer',
        amount: -100, date: monthAgo(1), type: 'expense', category: 'cat-food',
      },
      {
        id: 'txn-b', accountId: ACCOUNT.id, description: 'Water board',
        amount: -900, date: monthAgo(1), type: 'expense', category: 'cat-water',
      },
      {
        id: 'txn-c', accountId: ACCOUNT.id, description: 'Roof repair',
        amount: -5000, date: monthAgo(1), type: 'expense', category: '',
      },
    ], [
      ...CATEGORIES,
      { id: 'grp-util', name: 'Utilities', type: 'expense', level: 'sub' },
      { id: 'cat-water', name: 'Water', type: 'expense', level: 'detail', parentId: 'grp-util' },
    ]);

    const ordered = (first: string | RegExp, second: string | RegExp): boolean => {
      const a = screen.getByRole('button', { name: first });
      const b = screen.getByRole('button', { name: second });
      return Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
    };

    // Value, largest first is the default…
    expect(ordered('Utilities', 'Living')).toBe(true);
    // …A to Z reorders by name…
    fireEvent.click(screen.getByRole('button', { name: 'A to Z' }));
    expect(ordered('Living', 'Utilities')).toBe(true);
    // …and clicking it AGAIN turns the alphabet around (owner, 19 Aug:
    // "A-Z should be clickable to change to Z-A") — the label follows.
    fireEvent.click(screen.getByRole('button', { name: 'A to Z' }));
    expect(screen.getByRole('button', { name: 'Z to A' })).toBeInTheDocument();
    expect(ordered('Utilities', 'Living')).toBe(true);
    // ONE Value button, wearing an arrow: first click returns to value…
    fireEvent.click(screen.getByRole('button', { name: 'Value, largest first' }));
    expect(ordered('Utilities', 'Living')).toBe(true);
    // …second click turns the order around.
    fireEvent.click(screen.getByRole('button', { name: 'Value, largest first' }));
    expect(screen.getByRole('button', { name: 'Value, smallest first' })).toBeInTheDocument();
    expect(ordered('Living', 'Utilities')).toBe(true);
    // The unfiled £5,000 outweighs and out-alphabets both, and is still last.
    expect(ordered('Utilities', /Money out, not yet filed/)).toBe(true);
  });

  it('the months are hidden by default, and the toggle spreads them across like a full P&L', () => {
    renderForecast();

    expect(screen.queryByRole('table')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Show the months' }));

    // Twelve month columns plus Total and the monthly average.
    expect(screen.getByRole('table')).toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: 'Total' })).toBeInTheDocument();
    // Food's £100 in each of ITS OWN twelve cells — the section's cells
    // carry their own sums.
    const foodRow = screen.getByRole('button', { name: /Food/ }).closest('tr') as HTMLElement;
    expect(within(foodRow).getAllByText('(£100.00)')).toHaveLength(12);

    fireEvent.click(screen.getByRole('button', { name: 'Hide the months' }));
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });

  it('a forecast-exclusion verdict changes nothing on the Current tab', () => {
    renderForecast([excludedVerdict]);

    expect(screen.getByText('+£22,800.00')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Money out, not yet filed/ })).toBeInTheDocument();
  });

  it('a custom window averages over ITS month count, not twelve', () => {
    // Three months, one £300 row in the middle one — £100 a month.
    const year = now.getFullYear() - 2;
    renderForecast([], 'ready', [{
      id: 'txn-past', accountId: ACCOUNT.id, description: 'Old grocer',
      amount: -300, date: new Date(year, 1, 10), type: 'expense', category: 'cat-food',
    }]);

    fireEvent.click(screen.getByRole('button', { name: 'Custom' }));
    fireEvent.change(screen.getByLabelText('From'), { target: { value: `${year}-01` } });
    fireEvent.change(screen.getByLabelText('To'), { target: { value: `${year}-03` } });

    // FOUR agreeing figures by construction — the category, its group, its
    // side, and (with no income) the net — and £300 over three months is
    // £100 a month. The net's average wears the brackets its direction earns.
    expect(screen.getAllByText('(£300.00)')).toHaveLength(4);
    expect(screen.getByText('Net expenditure')).toBeInTheDocument();
    expect(screen.getAllByText('£100.00 a month')).toHaveLength(3);
    expect(screen.getByText('(£100.00) a month')).toBeInTheDocument();
  });

  it('the tax year window says its convention out loud', () => {
    renderForecast();
    fireEvent.click(screen.getByRole('button', { name: 'Tax year' }));
    expect(screen.getByText(/6 April \d{4} to 5 April \d{4}/)).toBeInTheDocument();
    expect(screen.getByText(/months run 6th to 5th, as tax months do/)).toBeInTheDocument();
  });

  it('the Forecast tab ASKS for the lazy-loaded verdicts when they have never been loaded', async () => {
    // The confirmed patterns the forecast is built from are verdicts; the
    // Actuals side reads none since the exclusion count left (2 Dec 2026).
    renderForecast([], 'idle');
    fireEvent.click(screen.getByRole('button', { name: 'Forecast' }));
    await waitFor(() => {
      expect(refreshSuggestionDismissals).toHaveBeenCalled();
    });
  });
});

describe('Forecast: the Forecast tab, one account\'s balance forward (owner, 1-2 Dec 2026)', () => {
  const TODAY = new Date(2026, 11, 2, 12, 0, 0);
  const SAVINGS: Account = {
    id: 'acc-savings', name: 'Synthetic Savings', type: 'savings', balance: 0,
    currency: 'GBP', lastUpdated: new Date(), openingBalance: 5000, isActive: true,
  };
  const CURRENT: Account = { ...ACCOUNT, openingBalance: 1000 };

  /** Six monthly payments on the 20th, June to November 2026. */
  const streamflix = (accountId: string): Transaction[] => Array.from({ length: 6 }, (_, i) => ({
    id: `sf-${accountId}-${i}`, accountId, description: 'STREAMFLIX',
    amount: -10.99, date: new Date(2026, 5 + i, 20), type: 'expense' as const, category: 'cat-food',
  }));

  const confirmed = (accountId: string): SuggestionDismissal => ({
    id: `dis-${accountId}`,
    kind: 'recurring-confirmed',
    subjectKey: recurringAnswerKey(accountId, 'out', normalisePayeeKey('STREAMFLIX')),
    subjectIds: [],
    dismissedAt: new Date(),
  });

  const openForecastTab = (accounts: Account[], transactions: Transaction[], dismissals: SuggestionDismissal[]): void => {
    __setAppContextValue({
      accounts,
      categories: CATEGORIES,
      transactions,
      isLoading: false,
      suggestionDismissals: dismissals,
      suggestionDismissalsStatus: 'ready',
      refreshSuggestionDismissals,
    });
    render(
      <MemoryRouter>
        <PreferencesProvider>
          <ToastProvider>
            <Forecast />
          </ToastProvider>
        </PreferencesProvider>
      </MemoryRouter>
    );
    fireEvent.click(screen.getByRole('button', { name: 'Forecast' }));
  };

  const forecastRows = (label: string): HTMLElement[] =>
    within(screen.getByTestId('forecast-lines')).getAllByRole('listitem').filter(row => row.textContent?.includes(label));

  // The shared setup (test/browserShims) mocks the clock for the whole file;
  // this describe stands on its own day, then hands the shared one back so
  // the describes after it read the clock they were written against.
  const SHARED_CLOCK = new Date();
  beforeEach(() => {
    vi.useRealTimers();
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(TODAY);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.setSystemTime(SHARED_CLOCK);
  });

  it('opens on the first open current account, ninety days ahead, starting from today\'s balance', () => {
    openForecastTab([SAVINGS, CURRENT], streamflix(CURRENT.id), [confirmed(CURRENT.id)]);

    expect(screen.getByRole('combobox', { name: 'Account to forecast' })).toHaveTextContent('Synthetic Current');
    expect(screen.getByRole('heading', { name: 'Forecast balance' })).toBeInTheDocument();
    expect(screen.getByText(/A forecast, not your balance/)).toHaveTextContent('to 2 Mar 2027');
    expect(screen.getByRole('img', { name: /^Forecast balance of Synthetic Current/ })).toBeInTheDocument();
    // The starting figure is its own first line, then every step by name:
    // 20 Dec, 20 Jan, 20 Feb.
    expect(within(screen.getByTestId('forecast-lines')).getAllByRole('listitem')[0]).toHaveTextContent('Balance today');
    expect(forecastRows('STREAMFLIX')).toHaveLength(3);
    // £1,000 less the six past payments (£934.06 today), less three more.
    expect(screen.getByTestId('forecast-lowest')).toHaveTextContent('Lowest forecast: £901.09 on 20 Feb 2027');
    expect(screen.queryByTestId('forecast-crossing')).not.toBeInTheDocument();
  });

  it('reaches twelve months when asked', () => {
    openForecastTab([CURRENT], streamflix(CURRENT.id), [confirmed(CURRENT.id)]);
    fireEvent.click(screen.getByRole('button', { name: '12 months' }));
    expect(screen.getByRole('button', { name: '12 months' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByText(/A forecast, not your balance/)).toHaveTextContent('to 2 Dec 2027');
    // 20 Dec 2026 to 20 Nov 2027.
    expect(forecastRows('STREAMFLIX')).toHaveLength(12);
  });

  it('falls back to the first open account when none is a current account', () => {
    openForecastTab([SAVINGS], streamflix(SAVINGS.id), [confirmed(SAVINGS.id)]);
    expect(screen.getByRole('combobox', { name: 'Account to forecast' })).toHaveTextContent('Synthetic Savings');
  });

  it('with no confirmed pattern says so and points to Recurring Payments, with no empty chart', () => {
    openForecastTab([CURRENT], streamflix(CURRENT.id), []);
    expect(screen.getByText('Nothing to forecast yet')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Recurring Payments' })).toHaveAttribute('href', '/recurring-payments');
    expect(screen.queryByRole('img', { name: /Forecast balance of/ })).not.toBeInTheDocument();
    expect(screen.queryByTestId('forecast-lines')).not.toBeInTheDocument();
  });

  it('says the consequence first when the forecast crosses the warning line', () => {
    const warned: Account = { ...CURRENT, openingBalance: 100, lowBalanceAlertEnabled: true, lowBalanceThreshold: 15 };
    openForecastTab([warned], streamflix(warned.id), [confirmed(warned.id)]);
    // £34.06 today → £23.07 on 20 Dec → £12.08 on 20 Jan, below £15.
    const crossing = screen.getByTestId('forecast-crossing');
    expect(crossing).toHaveTextContent('Forecast to go below your warning level on 20 Jan 2027.');
    expect(crossing.compareDocumentPosition(screen.getByTestId('forecast-lowest')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('a link from the Dashboard\'s warning opens the Forecast tab on the account it names', () => {
    __setAppContextValue({
      accounts: [CURRENT, SAVINGS],
      categories: CATEGORIES,
      transactions: streamflix(SAVINGS.id),
      isLoading: false,
      suggestionDismissals: [confirmed(SAVINGS.id)],
      suggestionDismissalsStatus: 'ready',
      refreshSuggestionDismissals,
    });
    render(
      <MemoryRouter initialEntries={[`/forecast?tab=forecast&account=${SAVINGS.id}`]}>
        <PreferencesProvider>
          <ToastProvider>
            <Forecast />
          </ToastProvider>
        </PreferencesProvider>
      </MemoryRouter>
    );
    expect(screen.getByRole('button', { name: 'Forecast' })).toHaveAttribute('aria-pressed', 'true');
    // Not the first current account, which is where the tab opens unasked.
    expect(screen.getByRole('combobox', { name: 'Account to forecast' })).toHaveTextContent('Synthetic Savings');
  });

  it('no longer reads the stored scenario: the placeholder that counted it is gone', () => {
    openForecastTab([CURRENT], streamflix(CURRENT.id), [confirmed(CURRENT.id)]);
    expect(seam.listForecastAdjustments).not.toHaveBeenCalled();
    expect(screen.queryByText(/Kept for it/)).not.toBeInTheDocument();
  });
});

describe('the statement agrees with the income and expenses report', () => {
  const row = (id: string, amount: number, category: string, more: Partial<Transaction> = {}): Transaction => ({
    id, accountId: ACCOUNT.id, description: id, amount, date: monthAgo(2),
    type: amount >= 0 ? 'income' : 'expense', category, ...more,
  });
  const rows = [
    row('Weekly shop', -100, 'cat-food'),
    row('Shop refund', 30, 'cat-food'),
    row('Payroll', 2000, 'cat-salary'),
    row('Payroll correction', -50, 'cat-salary'),
    row('Half a transfer', -80, '', { isSplit: true }),
  ];
  const transactionSplits: TransactionSplit[] = [
    { id: 'l1', transactionId: 'Half a transfer', category: 'cat-food', amount: -20, sortOrder: 0 },
    { id: 'l2', transactionId: 'Half a transfer', category: 'to-savings', amount: -60, sortOrder: 1 },
  ];
  const categories: Category[] = [
    ...CATEGORIES,
    { id: 'to-savings', name: 'To savings', type: 'both', level: 'detail', isTransferCategory: true },
  ];

  const open = (): void => {
    __setAppContextValue({ accounts: [ACCOUNT], categories, transactions: rows, transactionSplits, isLoading: false });
    render(
      <MemoryRouter><PreferencesProvider><ToastProvider><Forecast /></ToastProvider></PreferencesProvider></MemoryRouter>
    );
  };
  afterEach(() => __resetAppContextValue());

  it('takes money back off its category, and counts only the spending inside a split', () => {
    const report = computeIncomeExpense(rows, transactionSplits, categories);
    expect([report.income.toNumber(), report.expenses.toNumber()]).toEqual([1950, 90]);

    open();
    // The side, its group and its category; for income, the side and Salary.
    expect(screen.getAllByText('(£90.00)')).toHaveLength(3);
    expect(screen.getAllByText('+£1,950.00')).toHaveLength(2);
    expect(screen.getByText('+£1,860.00')).toBeInTheDocument();
    expect(screen.queryByText('Not in the figures above: no category yet')).not.toBeInTheDocument();
  });

  it('opens a category on the rows its figure comes to', () => {
    open();
    fireEvent.click(screen.getByRole('button', { name: /^Food/ }));
    for (const figure of ['(£100.00)', '+£30.00', '(£20.00)']) expect(screen.getByText(figure)).toBeInTheDocument();
  });
});

describe('Forecast — whole pounds, this page\'s own checkbox', () => {
  it('ticking it drops the pennies from every figure on the statement', () => {
    renderForecast();

    // Pennies by default…
    expect(screen.getAllByText('+£24,000.00')).toHaveLength(2);
    fireEvent.click(screen.getByRole('checkbox', { name: 'Hide decimals' }));
    // …whole pounds once asked: totals, averages, the net line, all of it.
    expect(screen.queryByText('+£24,000.00')).not.toBeInTheDocument();
    expect(screen.getAllByText('+£24,000')).toHaveLength(2);
    expect(screen.getByText('+£22,800')).toBeInTheDocument();
    expect(screen.getByText('£1,900 a month')).toBeInTheDocument();

    // And back, because it is a display choice, not a conversion.
    fireEvent.click(screen.getByRole('checkbox', { name: 'Hide decimals' }));
    expect(screen.getAllByText('+£24,000.00')).toHaveLength(2);
  });
});

describe('the statement on a phone', () => {
  const original = window.matchMedia;
  beforeEach(() => {
    window.matchMedia = (query: string) => ({ ...original(query), matches: query.includes('639.98px') });
  });
  afterEach(() => {
    window.matchMedia = original;
    __resetAppContextValue();
  });

  it('opens with income, expenditure and what is left, and explains itself after the statement', () => {
    renderForecast();
    const summary = screen.getByTestId('plan-phone-summary');
    // 12 x £2,000 in; 12 x £100 out; the roof has no category.
    expect(summary).toHaveTextContent('Income+£24,000.00');
    expect(summary).toHaveTextContent('Expenditure(£1,200.00)');
    expect(summary).toHaveTextContent('Net income+£22,800.00');
    const sections = screen.getByRole('button', { name: 'Income' });
    const explained = screen.getByText(/Transfers between your accounts are not income/);
    expect(summary.compareDocumentPosition(sections) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(sections.compareDocumentPosition(explained) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('chooses the months from a list, and keeps how it is shown behind More', () => {
    renderForecast();
    fireEvent.change(screen.getByRole('combobox', { name: 'Which months the figures read over' }), { target: { value: 'custom' } });
    expect(screen.getByLabelText('From')).toBeInTheDocument();

    expect(screen.queryByText('Show the months')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /^More/ }));
    expect(screen.getByText('Show the months')).toBeInTheDocument();
  });

  it('a fold keeps its focus when it is pressed', () => {
    renderForecast();
    const fold = screen.getByRole('button', { name: 'Living' });
    fold.focus();
    fireEvent.click(fold);
    expect(fold).toHaveFocus();
    expect(fold).toHaveAttribute('aria-expanded', 'false');
  });
});
