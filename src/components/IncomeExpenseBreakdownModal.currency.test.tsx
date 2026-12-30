import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import IncomeExpenseBreakdownModal from './IncomeExpenseBreakdownModal';
import { __resetAppContextValue, __setAppContextValue } from '../test/mocks/AppContextSupabase';
import { PreferencesProvider } from '../contexts/PreferencesContext';
import { toDecimal } from '../utils/decimal';
import type { Category, Transaction } from '../types';
import type { SplitExpandedTransaction } from '../utils/transactionSplits';

/** A subtotal is one figure in one currency; the rows under it keep their own. Figures invented. */

vi.mock('../hooks/useLedgerFlowConvert', () => ({
  useLedgerFlowConvert: () => (row: { accountId: string }) => (row.accountId === 'acc-usd' ? toDecimal(0.5) : null),
}));

const CATEGORIES: Category[] = [
  { id: 'type-expense', name: 'Expenses', type: 'expense', level: 'type' },
  { id: 'grp-travel', name: 'Travel', type: 'expense', level: 'sub', parentId: 'type-expense' },
  { id: 'det-hotels', name: 'Hotels', type: 'expense', level: 'detail', parentId: 'grp-travel' },
];

const row = (id: string, accountId: string, amount: number): SplitExpandedTransaction =>
  ({
    id, date: new Date(Date.UTC(2026, 3, 6)), description: `Payment ${id}`,
    amount, type: 'expense', category: 'det-hotels', accountId, cleared: false,
  } as Transaction as SplitExpandedTransaction);

describe('the breakdown list with two currencies', () => {
  beforeEach(() => {
    __setAppContextValue({
      categories: CATEGORIES,
      getSubCategories: (parentId?: string) => CATEGORIES.filter(c => c.parentId === parentId),
      getDetailCategories: (parentId?: string) => CATEGORIES.filter(c => c.parentId === parentId),
    });
  });
  afterEach(() => {
    cleanup();
    __resetAppContextValue();
  });

  it('adds a section up at each row’s rate', () => {
    const { container } = render(
      <PreferencesProvider>
        <IncomeExpenseBreakdownModal
          isOpen
          onClose={vi.fn()}
          title="Expenses"
          bucket="expense"
          rows={[row('home', 'acc-gbp', -100), row('away', 'acc-usd', -60)]}
          total={null}
          categories={CATEGORIES}
          onEditTransaction={vi.fn()}
        />
      </PreferencesProvider>
    );
    expect(screen.getAllByText(/130\.00/).length).toBeGreaterThan(0);
    expect(container.ownerDocument.body.textContent).not.toContain('160.00');
  });
});
