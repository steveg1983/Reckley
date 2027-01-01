/**
 * A phone card can become the editor in place.
 *
 * The register hands the list the id of the row being edited and something
 * to draw there; the list draws that instead of the card, and every other
 * card as before. What the editor IS lives in MobileQuickEditCard; this pins
 * only the swap.
 */
import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { InfiniteScrollTransactionList } from './InfiniteScrollTransactionList';
import type { Account, Transaction } from '../types';

const EVERYDAY: Account = {
  id: 'acc-everyday', name: 'Everyday Account', type: 'current', balance: 0, currency: 'GBP', lastUpdated: new Date('2026-06-02'),
};
const row = (over: Partial<Transaction> = {}): Transaction => ({
  id: 'txn-1', date: new Date('2026-06-02'), description: 'Synthetic row', amount: -12.5, type: 'expense',
  category: 'cat-groceries', accountId: EVERYDAY.id, cleared: false, ...over,
});

describe('the phone list draws the editor in place of the row being edited', () => {
  it('swaps only that card, leaves the others, and draws nothing extra when no row is being edited', () => {
    const rows = [row({ id: 'txn-1', description: 'FIRST ROW' }), row({ id: 'txn-2', description: 'SECOND ROW' })];
    const { rerender } = render(
      <InfiniteScrollTransactionList
        transactions={rows}
        accounts={[EVERYDAY]}
        categoryLabel={() => 'Groceries'}
        formatCurrency={(n) => `£${Math.abs(n).toFixed(2)}`}
        onEdit={vi.fn()}
        onDelete={vi.fn()}
        onView={vi.fn()}
        emptyContent={<p>nothing</p>}
        editingId="txn-2"
        renderEditor={(t) => <div data-testid="editor-for">{t.description} — editing</div>}
      />
    );

    expect(screen.getByTestId('editor-for')).toHaveTextContent('SECOND ROW — editing');
    expect(screen.getByText('FIRST ROW')).toBeInTheDocument();
    // The card's own line for the edited row is gone — the editor stands there.
    expect(screen.queryByText('SECOND ROW')).not.toBeInTheDocument();

    rerender(
      <InfiniteScrollTransactionList
        transactions={rows}
        accounts={[EVERYDAY]}
        categoryLabel={() => 'Groceries'}
        formatCurrency={(n) => `£${Math.abs(n).toFixed(2)}`}
        onEdit={vi.fn()}
        onDelete={vi.fn()}
        onView={vi.fn()}
        emptyContent={<p>nothing</p>}
        editingId={null}
        renderEditor={(t) => <div data-testid="editor-for">{t.description} — editing</div>}
      />
    );
    expect(screen.queryByTestId('editor-for')).not.toBeInTheDocument();
    expect(screen.getByText('SECOND ROW')).toBeInTheDocument();
  });
});

describe('the phone list opens at the row somebody was sent to', () => {
  const many = Array.from({ length: 300 }, (_, i) => row({ id: `txn-${i}`, description: `ROW ${i}` }));
  const list = (over: Partial<React.ComponentProps<typeof InfiniteScrollTransactionList>> = {}) => (
    <InfiniteScrollTransactionList
      transactions={many}
      accounts={[EVERYDAY]}
      categoryLabel={() => 'Groceries'}
      formatCurrency={(n) => `£${Math.abs(n).toFixed(2)}`}
      onEdit={vi.fn()}
      onDelete={vi.fn()}
      onView={vi.fn()}
      emptyContent={<p>nothing</p>}
      renderEditor={(t) => <div data-testid="editor-for">{t.description}</div>}
      {...over}
    />
  );
  const scrolledTo: Element[] = [];
  const original = Element.prototype.scrollIntoView;
  beforeEach(() => {
    scrolledTo.length = 0;
    Element.prototype.scrollIntoView = function (this: Element) { scrolledTo.push(this); };
  });
  afterEach(() => { Element.prototype.scrollIntoView = original; });

  it.each(['start', 'end'] as const)('loads as far as it and centres it once, growing from the %s', async (anchor) => {
    const sent = { rowId: 'txn-150', token: 1 };
    const { rerender } = render(list({ anchor, editingId: 'txn-150', arriveAt: sent }));
    expect(screen.getByTestId('editor-for')).toHaveTextContent('ROW 150');
    await waitFor(() => expect(scrolledTo).toHaveLength(1));
    expect(scrolledTo[0]).toHaveTextContent('ROW 150');

    // Saving it hands over a new array: the row stays, and the page is not moved again.
    rerender(list({ anchor, transactions: many.map(t => ({ ...t })), editingId: null, arriveAt: sent }));
    expect(screen.getByText('ROW 150')).toBeInTheDocument();
    await new Promise(resolve => setTimeout(resolve, 50));
    expect(scrolledTo).toHaveLength(1);
  });

  it('keeps what has been loaded when a row is saved, and starts again for a different list', async () => {
    const { rerender } = render(list());
    expect(screen.queryByText('ROW 25')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Load More' }));
    expect(await screen.findByText('ROW 25')).toBeInTheDocument();

    rerender(list({ transactions: many.map(t => ({ ...t })) }));
    expect(screen.getByText('ROW 25')).toBeInTheDocument();
    rerender(list({ transactions: many.slice(1) }));
    expect(screen.getByText('ROW 25')).toBeInTheDocument();

    rerender(list({ transactions: many.slice(0, 200) }));
    await waitFor(() => expect(screen.queryByText('ROW 25')).not.toBeInTheDocument());
  });
});
