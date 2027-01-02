/**
 * useGlobalSearch Tests  
 * Tests for the useGlobalSearch hook
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { renderHook } from '@testing-library/react';
import { useGlobalSearch } from '../useGlobalSearch';
import { AllProviders } from '../../test/testUtils';
import { formatDate } from '../../utils/dateFormatter';
import type { Account, Transaction, TransactionSplit, Budget, Goal, Category } from '../../types';

// Mock the useApp hook
const mockAccounts: Account[] = [
  {
    id: 'acc1',
    name: 'Test Checking Account',
    type: 'current',
    balance: 1000,
    currency: 'GBP',
    institution: 'Test Bank',
    lastUpdated: new Date()
  },
  {
    id: 'acc-usd',
    name: 'Dollars',
    type: 'current',
    balance: 0,
    currency: 'USD',
    lastUpdated: new Date()
  }
];

const mockTransactions: Transaction[] = [
  {
    id: 'tx1',
    description: 'Test Transaction',
    amount: 50,
    type: 'expense',
    category: 'cat1',
    accountId: 'acc1',
    date: new Date(),
    cleared: true
  },
  {
    id: 'tx-usd',
    description: 'Overseas Hotel',
    amount: 1042.5,
    type: 'expense',
    category: 'cat1',
    accountId: 'acc-usd',
    date: new Date(),
    cleared: true
  },
  {
    id: 'tx-split',
    description: 'Corner Shop',
    amount: -30,
    type: 'expense',
    category: '',
    isSplit: true,
    accountId: 'acc1',
    date: new Date(),
    cleared: true,
    notes: 'for the picnic',
    tags: ['holiday']
  }
];

const mockSplits: TransactionSplit[] = [
  { id: 's1', transactionId: 'tx-split', category: 'cat-veg', amount: -20, sortOrder: 0 },
  { id: 's2', transactionId: 'tx-split', category: 'cat1', amount: -10, sortOrder: 1 }
];

const mockBudgets: Budget[] = [
  {
    id: 'budget1',
    categoryId: 'cat1',
    amount: 500,
    period: 'monthly'
  }
];

const mockGoals: Goal[] = [
  {
    id: 'goal1',
    name: 'Test Goal',
    type: 'savings',
    targetAmount: 10000,
    currentAmount: 2000,
    targetDate: new Date('2025-12-31')
  }
];

const mockCategories: Category[] = [
  {
    id: 'cat1',
    name: 'Test Category',
    icon: '🛒'
  },
  { id: 'cat-food', name: 'Food', type: 'expense', level: 'sub' },
  { id: 'cat-veg', name: 'Greengrocer', type: 'expense', level: 'detail', parentId: 'cat-food' }
];

// Mock the correct module - useGlobalSearch imports from AppContextSupabase
vi.mock('../../contexts/AppContextSupabase', async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...actual,
    useApp: () => ({
      accounts: mockAccounts,
      transactions: mockTransactions,
      transactionSplits: mockSplits,
      budgets: mockBudgets,
      goals: mockGoals,
      categories: mockCategories
    })
  };
});

describe('useGlobalSearch', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe('initialization', () => {
    it('returns initial state correctly', () => {
      const { result } = renderHook(() => useGlobalSearch(''), {
        wrapper: AllProviders
      });

      expect(result.current).toMatchObject({
        results: [],
        hasResults: false,
        resultCount: 0
      });
    });

    it('returns empty results for short queries', () => {
      const { result } = renderHook(() => useGlobalSearch('a'), {
        wrapper: AllProviders
      });

      expect(result.current.results).toEqual([]);
      expect(result.current.hasResults).toBe(false);
      expect(result.current.resultCount).toBe(0);
    });
  });

  describe('search functionality', () => {
    it('performs search correctly', () => {
      const { result } = renderHook(() => useGlobalSearch('test'), {
        wrapper: AllProviders
      });

      expect(result.current.hasResults).toBe(true);
      expect(result.current.resultCount).toBeGreaterThan(0);
      expect(result.current.results[0]).toMatchObject({
        title: expect.any(String),
        description: expect.any(String),
        type: expect.stringMatching(/account|transaction|budget|goal|category/),
        score: expect.any(Number)
      });
    });

    it('searches accounts', () => {
      const { result } = renderHook(() => useGlobalSearch('checking'), {
        wrapper: AllProviders
      });

      expect(result.current.hasResults).toBe(true);
      const accountResult = result.current.results.find(r => r.type === 'account');
      expect(accountResult).toBeDefined();
      expect(accountResult?.title).toContain('Checking');
    });

    it('searches transactions', () => {
      const { result } = renderHook(() => useGlobalSearch('transaction'), {
        wrapper: AllProviders
      });

      expect(result.current.hasResults).toBe(true);
      const transactionResult = result.current.results.find(r => r.type === 'transaction');
      expect(transactionResult).toBeDefined();
    });

    it('searches budgets', () => {
      const { result } = renderHook(() => useGlobalSearch('category'), {
        wrapper: AllProviders
      });

      expect(result.current.hasResults).toBe(true);
      const budgetResult = result.current.results.find(r => r.type === 'budget');
      expect(budgetResult).toBeDefined();
    });

  });

  describe('scoring and sorting', () => {
    it('sorts results by score', () => {
      const { result } = renderHook(() => useGlobalSearch('test'), {
        wrapper: AllProviders
      });

      if (result.current.results.length > 1) {
        // Check that results are sorted by score descending
        for (let i = 0; i < result.current.results.length - 1; i++) {
          expect(result.current.results[i].score).toBeGreaterThanOrEqual(
            result.current.results[i + 1].score
          );
        }
      }
    });

    it('includes match information', () => {
      const { result } = renderHook(() => useGlobalSearch('test'), {
        wrapper: AllProviders
      });

      if (result.current.hasResults) {
        expect(result.current.results[0]).toHaveProperty('matches');
        expect(Array.isArray(result.current.results[0].matches)).toBe(true);
      }
    });
  });

  describe('edge cases', () => {
    it('handles empty query', () => {
      const { result } = renderHook(() => useGlobalSearch(''), {
        wrapper: AllProviders
      });

      expect(result.current.results).toEqual([]);
      expect(result.current.hasResults).toBe(false);
      expect(result.current.resultCount).toBe(0);
    });

    it('finds an amount as it is printed, pence and commas included', () => {
      for (const typed of ['42.50', '1,042.50', '$1,042.50']) {
        const { result } = renderHook(() => useGlobalSearch(typed), { wrapper: AllProviders });
        expect(result.current.results.map(r => r.id)).toContain('tx-usd');
      }
    });

    it('prints a payment in its own account\u2019s currency', () => {
      const { result } = renderHook(() => useGlobalSearch('overseas'), { wrapper: AllProviders });
      const row = result.current.results.find(r => r.id === 'tx-usd');
      expect(row?.description).toContain('$1,042.50');
      expect(row?.description).not.toContain('£');
    });

    it('says which day and which account, so one visit to a shop is not the next', () => {
      const { result } = renderHook(() => useGlobalSearch('overseas hotel'), { wrapper: AllProviders });
      const found = result.current.results.find(r => r.id === 'tx-usd');
      expect(found?.description).toMatch(new RegExp(`^${formatDate(new Date())} · Dollars · `));
    });

    it('prints no empty brackets for a payment with no category', () => {
      const { result } = renderHook(() => useGlobalSearch('overseas'), { wrapper: AllProviders });
      expect(result.current.results.find(r => r.id === 'tx-usd')?.description).not.toContain('()');
    });

    it.each([
      ['a category of one of its lines', 'greengrocer'],
      ['the group that category is in', 'food'],
      ['its notes', 'picnic'],
      ['a tag', 'holiday']
    ])('finds a split payment by %s, and shows it', (_what, typed) => {
      const { result } = renderHook(() => useGlobalSearch(typed), { wrapper: AllProviders });
      const row = result.current.results.find(r => r.id === 'tx-split');
      expect(row?.description.toLowerCase()).toContain(typed);
      expect(row?.description).toContain('Split: Food > Greengrocer, Test Category');
    });

    it('wants every word, though not all in one place', () => {
      const ids = (typed: string): string[] =>
        renderHook(() => useGlobalSearch(typed), { wrapper: AllProviders }).result.current.results.map(r => r.id);
      expect(ids('corner picnic £30.00')).toEqual(['tx-split']);
      expect(ids('corner overseas')).toEqual([]);
    });

    it('puts the newest of equal matches first', () => {
      const older = { ...mockTransactions[2], id: 'tx-older', date: new Date('2020-01-01') };
      mockTransactions.unshift(older);
      try {
        const { result } = renderHook(() => useGlobalSearch('corner'), { wrapper: AllProviders });
        expect(result.current.results.map(r => r.id)).toEqual(['tx-split', 'tx-older']);
      } finally {
        mockTransactions.shift();
      }
    });

    it('shows notes and tags only when they are why it was found', () => {
      const { result } = renderHook(() => useGlobalSearch('corner'), { wrapper: AllProviders });
      const row = result.current.results.find(r => r.id === 'tx-split');
      expect(row?.description).not.toContain('picnic');
      expect(row?.description).not.toContain('holiday');
    });

    it('does not call a missing bank name Unknown', () => {
      const { result } = renderHook(() => useGlobalSearch('dollars'), { wrapper: AllProviders });
      const row = result.current.results.find(r => r.id === 'acc-usd');
      expect(row?.description).not.toContain('Unknown');
    });

    it('handles query with only spaces', () => {
      const { result } = renderHook(() => useGlobalSearch('   '), {
        wrapper: AllProviders
      });

      expect(result.current.results).toEqual([]);
      expect(result.current.hasResults).toBe(false);
    });

    it('handles query with no matches', () => {
      const { result } = renderHook(() => useGlobalSearch('nonexistentquery12345'), {
        wrapper: AllProviders
      });

      expect(result.current.results).toEqual([]);
      expect(result.current.hasResults).toBe(false);
      expect(result.current.resultCount).toBe(0);
    });
  });
});