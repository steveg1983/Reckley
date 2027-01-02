import React, { createRef } from 'react';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, useNavigate } from 'react-router-dom';
import GlobalSearch, { type GlobalSearchHandle } from '../GlobalSearch';

vi.mock('react-router-dom', async () => {
  const actual = await vi.importActual<typeof import('react-router-dom')>('react-router-dom');
  return {
    ...actual,
    useNavigate: vi.fn()
  };
});

vi.mock('../../hooks/useDebounce', () => ({
  useDebounce: (value: string) => value
}));

/**
 * `data` is the record itself, as the real hook returns it — and it is
 * load-bearing here, not decoration: a transaction result is routed to its own
 * account's register, which the panel can only work out from the row.
 */
const baseResults = [
  {
    id: 'acc-1',
    type: 'account' as const,
    title: 'Main Checking Account',
    description: 'Balance: $1,500.00',
    data: { id: 'acc-1', name: 'Main Checking Account' },
    matches: [] as string[]
  },
  {
    id: 'trans-1',
    type: 'transaction' as const,
    title: 'Coffee Shop Transaction',
    description: '$4.50 on Jan 15, 2024',
    data: { id: 'trans-1', accountId: 'acc-1', description: 'Coffee Shop Transaction' },
    matches: [] as string[]
  }
];

vi.mock('../../hooks/useGlobalSearch', () => ({
  useGlobalSearch: (query: string) => {
    if (!query || query.length < 2) {
      baseResults.forEach((result) => {
        result.matches = [];
      });
      return { results: [], hasResults: false, resultCount: 0 };
    }

    if (query === 'nomatch') {
      baseResults.forEach((result) => {
        result.matches = [];
      });
      return { results: [], hasResults: false, resultCount: 0 };
    }

    baseResults.forEach((result) => {
      result.matches = [query];
    });

    return {
      results: baseResults,
      hasResults: true,
      resultCount: baseResults.length
    };
  }
}));

vi.mock('../icons', () => ({
  SearchIcon: ({ className }: { className?: string }) => <div data-testid="search-icon" className={className}>Search</div>,
  WalletIcon: () => <div data-testid="wallet-icon">Wallet</div>,
  CreditCardIcon: () => <div data-testid="credit-card-icon">CreditCard</div>,
  TargetIcon: () => <div data-testid="target-icon">Target</div>,
  GoalIcon: () => <div data-testid="goal-icon">Goal</div>
}));

const mockNavigate = vi.fn();

const renderSearch = (props: Partial<React.ComponentProps<typeof GlobalSearch>> = {}) => {
  return render(
    <MemoryRouter>
      <GlobalSearch {...props} />
    </MemoryRouter>
  );
};

describe('GlobalSearch (inline)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    (useNavigate as any).mockReturnValue(mockNavigate);
  });

  it('renders search input', () => {
    renderSearch();
    expect(screen.getByPlaceholderText('Search transactions, accounts, budgets...')).toBeInTheDocument();
  });

  it('focuses input when autoFocus is true', () => {
    renderSearch({ autoFocus: true });
    const input = screen.getByPlaceholderText('Search transactions, accounts, budgets...');
    expect(document.activeElement).toBe(input);
  });

  it('exposes focusInput via ref', () => {
    const ref = createRef<GlobalSearchHandle>();
    render(
      <MemoryRouter>
        <GlobalSearch ref={ref} />
      </MemoryRouter>
    );

    ref.current?.focusInput();
    const input = screen.getByPlaceholderText('Search transactions, accounts, budgets...');
    expect(document.activeElement).toBe(input);
  });

  it('shows helper panel when focused and query is short', async () => {
    renderSearch();
    const input = screen.getByPlaceholderText('Search transactions, accounts, budgets...');
    await userEvent.click(input);
    expect(await screen.findByText('Start typing to search…')).toBeInTheDocument();
  });

  it('displays search results when typing', async () => {
    renderSearch({ autoFocus: true });
    const input = screen.getByPlaceholderText('Search transactions, accounts, budgets...');
    await userEvent.type(input, 'checking');

    await waitFor(() => {
      expect(
        screen.getByRole('button', { name: /Main Checking Account/i })
      ).toBeInTheDocument();
      expect(
        screen.getByRole('button', { name: /Coffee Shop Transaction/i })
      ).toBeInTheDocument();
      // Anchored: the panel's footer also counts them ("See all 2 results in
      // Find"), and an unanchored match would find either and prove neither.
      expect(screen.getByText(/^2 results$/i)).toBeInTheDocument();
    });
  });

  it('marks every match, and only the match', async () => {
    renderSearch({ autoFocus: true });
    await userEvent.type(screen.getByRole('combobox'), 'ac');

    // "Coffee Shop Transaction" and "Main Checking Account": one "ac" each,
    // in whatever case the row is written in.
    const options = await screen.findAllByRole('option');
    expect(options.map(option => [...option.querySelectorAll('mark')].map(mark => mark.textContent)))
      .toEqual([['Ac'], ['ac']]);
    expect(options[0]).toHaveTextContent('Main Checking Account');
  });

  it('shows a payee written with angle brackets as it is written', async () => {
    const written = baseResults[1].title;
    baseResults[1].title = 'Shop <b>& Sons</b> <img src=x>';
    try {
      renderSearch({ autoFocus: true });
      await userEvent.type(screen.getByRole('combobox'), 'sons');

      const option = (await screen.findAllByRole('option'))[1];
      expect(option).toHaveTextContent('Shop <b>& Sons</b> <img src=x>');
      expect(option.querySelector('img, b')).toBeNull();
      expect(option.querySelector('mark')).toHaveTextContent('Sons');
    } finally {
      baseResults[1].title = written;
    }
  });

  it('shows no results message when nothing matches', async () => {
    renderSearch({ autoFocus: true });
    const input = screen.getByPlaceholderText('Search transactions, accounts, budgets...');
    await userEvent.type(input, 'nomatch');

    await waitFor(() => {
      expect(screen.getByText(/No results found/i)).toBeInTheDocument();
    });
  });

  it('navigates when a result is clicked', async () => {
    renderSearch({ autoFocus: true });
    const input = screen.getByPlaceholderText('Search transactions, accounts, budgets...');
    await userEvent.type(input, 'checking');

    const resultButton = await screen.findByRole('button', { name: /Main Checking Account/i });
    await userEvent.click(resultButton);

    expect(mockNavigate).toHaveBeenCalledWith('/accounts/acc-1');
  });

  it('supports keyboard navigation', async () => {
    renderSearch({ autoFocus: true });
    const input = screen.getByPlaceholderText('Search transactions, accounts, budgets...');
    await userEvent.type(input, 'checking');

    await userEvent.keyboard('{ArrowDown}');

    await waitFor(() => {
      const options = screen.getAllByRole('option');
      expect(options[1]).toHaveAttribute('aria-selected', 'true');
    });

    await userEvent.keyboard('{Enter}');

    // Onto the row, in the register of the account that holds it — Money's
    // Find. It used to point at `/transactions?search=<id>`, a page that is
    // now retired and that never read a `search` parameter while it existed.
    expect(mockNavigate).toHaveBeenCalledWith('/accounts/acc-1?txn=trans-1');
  });

  /**
   * The drop-down is a shortlist. A search that matches ninety rows has to be
   * able to go somewhere, and that somewhere is Find, carrying the words the
   * user has already typed.
   */
  it('closes when focus moves on to something else, and not when it goes nowhere', async () => {
    renderSearch();
    const after = document.createElement('button');
    document.body.appendChild(after);
    const input = screen.getByRole('combobox');
    await userEvent.type(input, 'coffee');
    expect(screen.getByRole('listbox')).toBeInTheDocument();

    fireEvent.blur(input, { relatedTarget: null });
    expect(screen.getByRole('listbox')).toBeInTheDocument();

    fireEvent.blur(input, { relatedTarget: after });
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
    after.remove();
  });

  it('brings the line the arrow keys reach into view, and names it', async () => {
    const scrolledTo: Element[] = [];
    const original = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = function (this: Element): void { scrolledTo.push(this); };
    try {
      renderSearch();
      const input = screen.getByRole('combobox');
      await userEvent.type(input, 'coffee');
      await userEvent.keyboard('{ArrowDown}');
      const second = screen.getAllByRole('option')[1];
      expect(scrolledTo.at(-1)).toBe(second);
      expect(input).toHaveAttribute('aria-activedescendant', second?.id);
    } finally {
      Element.prototype.scrollIntoView = original;
    }
  });

  it('offers a way through to Find, carrying the query', async () => {
    renderSearch({ autoFocus: true });
    const input = screen.getByPlaceholderText('Search transactions, accounts, budgets...');
    await userEvent.type(input, 'coffee shop');

    const seeAll = await screen.findByRole('button', { name: 'See matching transactions in Find' });
    await userEvent.click(seeAll);

    expect(mockNavigate).toHaveBeenCalledWith('/find?q=coffee%20shop');
  });

  it('keeps the way through out of the list of options', async () => {
    renderSearch({ autoFocus: true });
    const input = screen.getByPlaceholderText('Search transactions, accounts, budgets...');
    await userEvent.type(input, 'checking');

    await screen.findByRole('button', { name: 'See matching transactions in Find' });

    // A screen reader walking the results with the arrows must not land on it
    // as though it were a result.
    expect(screen.getAllByRole('option')).toHaveLength(2);
  });
});
