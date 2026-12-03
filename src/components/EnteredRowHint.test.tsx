/**
 * The words of the review surface's hint, one candidate and several. Which
 * rows get one is utils/enteredRowHints; the register's wiring is
 * pages/__tests__/AccountTransactions.enteredRowHint.test.tsx. Invented data.
 */

import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import EnteredRowHint from './EnteredRowHint';
import type { EnteredRowCandidate, HintRow } from '../utils/enteredRowHints';

const entered = (id: string, day: number, description: string): HintRow => ({
  id,
  accountId: 'acc-current',
  date: new Date(2026, 10, day),
  amount: -42.5,
  description,
  category: 'cat-water',
  type: 'expense',
  origin: 'expected',
});

const candidate = (row: HintRow, days: number): EnteredRowCandidate<HintRow> => ({ entered: row, days, sameMoney: true });

describe('EnteredRowHint', () => {
  it('names the one entered row by its day, and opens it', () => {
    const onOpen = vi.fn();
    const row = entered('txn-entered', 8, 'Hollybank Water');
    render(<EnteredRowHint candidates={[candidate(row, 2)]} onOpen={onOpen} />);

    expect(screen.getByText('This may be the payment you entered on 8 November from an expected item.')).toBeInTheDocument();
    const open = screen.getByRole('button', { name: 'Open it' });
    expect(open).toHaveAttribute('title', expect.stringContaining('Hollybank Water'));
    fireEvent.click(open);
    expect(onOpen).toHaveBeenCalledWith(row);
  });

  it('says how many when there are several, and opens the nearest', () => {
    const onOpen = vi.fn();
    const nearest = entered('txn-near', 9, 'Hollybank Water');
    render(
      <EnteredRowHint
        layout="card"
        candidates={[candidate(nearest, 1), candidate(entered('txn-far', 13, 'Hollybank Water'), 3)]}
        onOpen={onOpen}
      />
    );

    expect(screen.getByText(
      'This may be one of 2 payments you entered from expected items. The nearest is on 9 November.'
    )).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Open the nearest' }));
    expect(onOpen).toHaveBeenCalledWith(nearest);
  });

  it('renders nothing with no candidate', () => {
    const { container } = render(<EnteredRowHint candidates={[]} onOpen={vi.fn()} />);
    expect(container).toBeEmptyDOMElement();
  });
});
