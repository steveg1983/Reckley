import { useMemo } from 'react';
import { useApp } from '../contexts/AppContextSupabase';
import type { Account, Transaction, Budget } from '../types';
import { toDateMs } from '../utils/dateBoundary';
import { toDecimal } from '../utils/decimal';
import { useCurrencyDecimal } from './useCurrencyDecimal';
import { useCategoryLabel } from './useCategoryLabel';
import { useRowMoney } from './useRowMoney';
import { useKnownAccountNames } from './useAccountNames';
import { formatDate } from '../utils/dateFormatter';

export interface SearchResult {
  id: string;
  type: 'account' | 'transaction' | 'budget' | 'category';
  title: string;
  description: string;
  data: Account | Transaction | Budget | { id: string; name: string };
  score: number;
  matches: string[];
  icon?: React.ComponentType<Record<string, unknown>>;
}

/** An amount as it is printed, pence and all: "42.50" is not in "42.5". */
const typedAmount = (amount: number | undefined): string => toDecimal(amount ?? 0).toFixed(2);
/** "£1,234.50", typed the way it is printed. */
const asPlainAmount = (term: string): string => term.replace(/[£$€,]/g, '');

type Logger = Pick<Console, 'error'>;
const searchLogger: Logger = typeof console !== 'undefined' ? console : { error: () => {} };

export function useGlobalSearch(query: string): {
  results: SearchResult[];
  hasResults: boolean;
  resultCount: number;
} {
  const { accounts, transactions, budgets, categories } = useApp();
  const { formatCurrency } = useCurrencyDecimal();
  // Closed accounts too: their payments are found, in their own currency.
  const moneyOf = useRowMoney();
  const accountName = useKnownAccountNames();
  // What the register's Category column reads: a split by its lines, a
  // transfer by its account, and the group a category sits in.
  const { categoryLabel } = useCategoryLabel(transactions);

  const searchResults = useMemo(() => {
    if (!query || query.length < 2) {
      return [];
    }

    const results: SearchResult[] = [];
    const searchTerms = query.toLowerCase().split(' ').filter(term => term.length > 0);
    const amountTerms = searchTerms.map(asPlainAmount).filter(term => term.length > 0);

    try {

    // Helper function to calculate search score
    const calculateScore = (text: string, terms: string[]): { score: number; matches: string[] } => {
      const lowerText = text.toLowerCase();
      let score = 0;
      const matches: string[] = [];

      terms.forEach(term => {
        if (lowerText.includes(term)) {
          // Exact match gets higher score
          if (lowerText === term) {
            score += 100;
          } else if (lowerText.startsWith(term)) {
            score += 50;
          } else {
            score += 20;
          }
          matches.push(term);
        }
      });

      return { score, matches };
    };

    // Helper function to get category name
    const getCategoryName = (categoryId: string | undefined): string => {
      if (!categoryId) return '';
      const category = categories.find(cat => cat.id === categoryId);
      return category?.name || '';
    };

    /** Every word typed must be somewhere, as Find asks too; a lone currency sign asks nothing. */
    const findsEveryWord = (matches: string[]): boolean =>
      searchTerms.every(term => {
        const plain = asPlainAmount(term);
        return plain === '' || matches.includes(term) || matches.includes(plain);
      });

    // Search accounts
    accounts.forEach(account => {
      try {
        const titleScore = calculateScore(account.name, searchTerms);
        const institutionScore = calculateScore(account.institution || '', searchTerms);
        const typeScore = calculateScore(account.type, searchTerms);
        
        const totalScore = titleScore.score + institutionScore.score + typeScore.score;
        const allMatches = [...titleScore.matches, ...institutionScore.matches, ...typeScore.matches];

        if (totalScore > 0 && findsEveryWord(allMatches)) {
          const balanceDecimal = toDecimal(account.balance ?? 0);
          const balance = formatCurrency(balanceDecimal, account.currency || 'GBP');
          results.push({
            id: account.id,
            type: 'account',
            title: account.name,
            description: account.institution
              ? `${account.type} at ${account.institution} - ${balance}`
              : `${account.type} - ${balance}`,
            data: account,
            score: totalScore,
            matches: [...new Set(allMatches)],
          });
        }
      } catch (error) {
        searchLogger.error('Error searching account:', account.id, error as Error);
      }
    });

    // Search transactions
    transactions.forEach(transaction => {
      try {
        const descriptionScore = calculateScore(transaction.description, searchTerms);
        const category = categoryLabel(transaction);
        const categoryScore = calculateScore(category, searchTerms);
        const amountScore = calculateScore(typedAmount(transaction.amount), amountTerms);
        const typeScore = calculateScore(transaction.type, searchTerms);
        const notesScore = calculateScore(transaction.notes ?? '', searchTerms);
        const tags = (transaction.tags ?? []).join(', ');
        const tagsScore = calculateScore(tags, searchTerms);

        const scores = [descriptionScore, categoryScore, amountScore, typeScore, notesScore, tagsScore];
        const totalScore = scores.reduce((sum, part) => sum + part.score, 0);
        const allMatches = scores.flatMap(part => part.matches);

        if (totalScore > 0 && findsEveryWord(allMatches)) {
          const amountFormatted = moneyOf(transaction.amount ?? 0, transaction.accountId);
          // Shown when they are why the payment was found.
          const found = [
            notesScore.score > 0 ? transaction.notes : '',
            tagsScore.score > 0 ? tags : ''
          ];
          results.push({
            id: transaction.id,
            type: 'transaction',
            title: transaction.description,
            // The day and the account are what tell one visit to a shop from the next.
            description: [
              formatDate(transaction.date), accountName(transaction.accountId), amountFormatted, category, ...found
            ].filter(Boolean).join(' · '),
            data: transaction,
            score: totalScore,
            matches: [...new Set(allMatches)],
          });
        }
      } catch (error) {
        searchLogger.error('Error searching transaction:', transaction.id, error as Error);
      }
    });

    // Search budgets
    budgets.forEach(budget => {
      try {
        const categoryScore = calculateScore(getCategoryName(budget.categoryId), searchTerms);
        const amountScore = calculateScore(typedAmount(budget.amount), amountTerms);
        const periodScore = calculateScore(budget.period, searchTerms);
        
        const totalScore = categoryScore.score + amountScore.score + periodScore.score;
        const allMatches = [...categoryScore.matches, ...amountScore.matches, ...periodScore.matches];

        if (totalScore > 0 && findsEveryWord(allMatches)) {
          const amountFormatted = formatCurrency(budget.amount ?? 0);
          results.push({
            id: budget.id,
            type: 'budget',
            title: `${getCategoryName(budget.categoryId)} Budget`,
            description: `${budget.period} budget - ${amountFormatted}`,
            data: budget,
            score: totalScore,
            matches: [...new Set(allMatches)],
          });
        }
      } catch (error) {
        searchLogger.error('Error searching budget:', budget.id, error as Error);
      }
    });

    // The best first, and of equals the newest: only the top of this is drawn.
    const when = (result: SearchResult): number => ('date' in result.data ? toDateMs(result.data.date) : 0);
    return results.sort((a, b) => b.score - a.score || when(b) - when(a));
    } catch (error) {
      searchLogger.error('Error in global search:', error as Error);
      return [];
    }
  }, [query, accounts, transactions, budgets, categories, formatCurrency, moneyOf, accountName, categoryLabel]);

  return {
    results: searchResults,
    hasResults: searchResults.length > 0,
    resultCount: searchResults.length,
  };
}
