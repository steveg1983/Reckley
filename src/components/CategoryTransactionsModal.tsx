import { useState, useEffect, useMemo } from 'react';
import { XIcon } from './icons/XIcon';
import { CalendarIcon } from './icons/CalendarIcon';
import { SearchIcon } from './icons/SearchIcon';
import { XCircleIcon } from './icons/XCircleIcon';
import { useApp } from '../contexts/AppContextSupabase';
import { useCurrencyDecimal } from '../hooks/useCurrencyDecimal';
import { useRowMoney, useRowWorth } from '../hooks/useRowMoney';
import { useAccountNames } from '../hooks/useAccountNames';
import { useHistoricalAccounts } from '../hooks/useHistoricalAccounts';
import { matchesFindText } from '../utils/findTransactions';
import { ledgerDayOf } from '../utils/dayKey';
import { toDecimal } from '../utils/decimal';
import { formatCount } from '../utils/localeFormat';
import EditTransactionModal from './EditTransactionModal';
import DatePicker from './common/DatePicker';
import { expandSplitTransactions, type SplitExpandedTransaction } from '../utils/transactionSplits';
import type { Transaction } from '../types';
import { useBackdropDismiss } from '../hooks/useBackdropDismiss';
import { getDateLocale, formatShortDate } from '../utils/dateFormatter';

interface CategoryTransactionsModalProps {
  isOpen: boolean;
  onClose: () => void;
  categoryId: string;
  categoryName: string;
}

type TransactionFilter = 'all' | 'income' | 'expense';

export default function CategoryTransactionsModal({ 
  isOpen, 
  onClose, 
  categoryId,
  categoryName 
}: CategoryTransactionsModalProps) {
  // Press AND release must both be on the backdrop — see useBackdropDismiss.
  const backdropDismiss = useBackdropDismiss(onClose);


  const { transactions, transactionSplits, accounts } = useApp();
  const { formatCurrency } = useCurrencyDecimal();
  const moneyOf = useRowMoney();
  const worthOf = useRowWorth();
  const accountName = useAccountNames();
  const everyAccount = useHistoricalAccounts(accounts);
  
  // Filter states
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [debouncedSearchQuery, setDebouncedSearchQuery] = useState('');
  const [transactionFilter, setTransactionFilter] = useState<TransactionFilter>('all');
  // Row click-through: opens the full transaction editor so rows can be
  // re-categorised (or otherwise fixed) without leaving this list. Saving a
  // category change recomputes categoryTransactions, so the row leaves the
  // list on its own.
  const [editingTransaction, setEditingTransaction] = useState<Transaction | null>(null);

  // All rows filed under this category — split parents expand into their
  // per-line virtual rows first, so a split line shows here under ITS
  // category, carrying the line's amount (not the parent's total).
  const categoryTransactions = useMemo<SplitExpandedTransaction[]>(() => {
    return expandSplitTransactions(transactions, transactionSplits)
      .filter(t => t.category === categoryId);
  }, [transactions, transactionSplits, categoryId]);
  
  // Apply filters
  const filteredTransactions = useMemo(() => {
    let filtered = categoryTransactions;
    
    // Transaction type filtering
    if (transactionFilter === 'income') {
      filtered = filtered.filter(t => 
        t.type === 'income' || (t.type === 'transfer' && t.amount > 0)
      );
    } else if (transactionFilter === 'expense') {
      filtered = filtered.filter(t => 
        t.type === 'expense' || (t.type === 'transfer' && t.amount < 0)
      );
    }
    
    // Date filtering
    if (fromDate) {
      filtered = filtered.filter(t => ledgerDayOf(t.date) >= fromDate);
    }
    
    if (toDate) {
      filtered = filtered.filter(t => ledgerDayOf(t.date) <= toDate);
    }
    
    // Search filtering - Enhanced search with multiple field support
    if (debouncedSearchQuery.trim()) {
      const query = debouncedSearchQuery.toLowerCase().trim();
      const queryWords = query.split(/\s+/); // Split by whitespace for multi-word search
      
      filtered = filtered.filter(t => {
        const account = everyAccount.find(a => a.id === t.accountId);
        
        // First check description directly for better performance
        const descriptionLower = t.description.toLowerCase();
        if (queryWords.every(word => descriptionLower.includes(word))) {
          return true;
        }

        // An amount typed as it is printed, pence and commas included.
        if (matchesFindText(t, query)) return true;
        
        // If not found in description, check all fields
        const searchableFields = [
          t.description,
          t.amount.toString(),
          Math.abs(t.amount).toString(),
          moneyOf(Math.abs(t.amount), t.accountId),
          accountName(t.accountId),
          account?.institution || '',
          t.type,
          t.categoryName || categoryName,
          formatShortDate(t.date),
          new Date(t.date).toLocaleDateString(getDateLocale(), { day: 'numeric', month: 'short', year: 'numeric' }),
          t.notes || '',
          t.tags?.join(' ') || ''
        ];
        
        // Join and search
        const searchableText = searchableFields.join(' ').toLowerCase();
        
        // Check if ALL query words are found (AND search)
        return queryWords.every(word => searchableText.includes(word));
      });
    }
    
    // Sort by date (newest first)
    return filtered.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
  }, [categoryTransactions, fromDate, toDate, debouncedSearchQuery, transactionFilter, everyAccount, accountName, moneyOf, categoryName]);
  
  // Debounce search query for better performance
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearchQuery(searchQuery);
    }, 150); // Reduced to 150ms for faster response
    
    return () => clearTimeout(timer);
  }, [searchQuery]);
  
  // Calculate totals
  const totals = useMemo(() => {
    let income = toDecimal(0);
    let expense = toDecimal(0);
    let leftOut = 0;

    filteredTransactions.forEach(t => {
      const worth = worthOf(t);
      if (worth === null) {
        leftOut += 1;
      } else if (t.type === 'income' || (t.type === 'transfer' && t.amount > 0)) {
        income = income.plus(worth);
      } else if (t.type === 'expense' || (t.type === 'transfer' && t.amount < 0)) {
        expense = expense.plus(worth.abs());
      }
    });

    return { income: income.toNumber(), expense: expense.toNumber(), net: income.minus(expense).toNumber(), leftOut };
  }, [filteredTransactions, worthOf]);
  
  // Set initial date range to show all transactions
  useEffect(() => {
    if (isOpen && categoryTransactions.length > 0) {
      // Find earliest and latest transaction dates
      const dates = categoryTransactions.map(t => new Date(t.date).getTime());
      const earliestDate = new Date(Math.min(...dates));
      const latestDate = new Date(Math.max(...dates));
      
      // Only set if not already set
      if (!fromDate) {
        setFromDate(earliestDate.toISOString().split('T')[0]);
      }
      if (!toDate) {
        setToDate(latestDate.toISOString().split('T')[0]);
      }
    }
  }, [isOpen, categoryTransactions, fromDate, toDate]);
  
  // Reset filters when closing
  useEffect(() => {
    if (!isOpen) {
      setSearchQuery('');
      setTransactionFilter('all');
      setFromDate('');
      setToDate('');
      setEditingTransaction(null);
    }
  }, [isOpen]);
  
  if (!isOpen) return null;
  
  return (
    <div className="fixed inset-0 bg-black bg-opacity-50 flex items-end sm:items-center justify-center z-50"
          {...backdropDismiss}>
      <div className="bg-white dark:bg-gray-800 rounded-t-lg sm:rounded-lg shadow-xl w-full sm:max-w-4xl max-h-[90vh] sm:max-h-[85vh] flex flex-col">
        {/* Header */}
        <div className="px-4 sm:px-6 py-3 sm:py-4 border-b border-gray-200 dark:border-gray-700">
          <div className="flex justify-between items-center">
            <div>
              <h2 className="text-lg sm:text-xl font-semibold text-gray-900 dark:text-white">
                Transactions in "{categoryName}"
              </h2>
              <p className="text-xs sm:text-sm text-gray-500 dark:text-gray-400 mt-1">
                {categoryTransactions.length} total transactions
              </p>
            </div>
            <button
              onClick={onClose}
              className="p-1 -m-1 text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-200"
            >
              <XIcon size={24} />
            </button>
          </div>
        </div>
        
        {/* Filters */}
        <div className="px-4 sm:px-6 py-3 sm:py-4 border-b border-gray-200 dark:border-gray-700 space-y-3">
          {/* Transaction Type Filter */}
          <div className="flex flex-wrap gap-2">
            <button
              onClick={() => setTransactionFilter('all')}
              className={`px-3 py-1.5 rounded-lg text-sm font-medium transition-colors ${
                transactionFilter === 'all'
                  ? 'bg-[#1a2332] text-white'
                  : 'bg-gray-100 dark:bg-gray-700 text-gray-700 dark:text-gray-300 hover:bg-gray-200 dark:hover:bg-gray-600'
              }`}
            >
              All Transactions
            </button>
            <button
              onClick={() => setTransactionFilter('income')}
              className={`px-3 py-1.5 rounded-lg text-sm font-medium transition-colors ${
                transactionFilter === 'income'
                  ? 'bg-green-500 text-white'
                  : 'bg-gray-100 dark:bg-gray-700 text-gray-700 dark:text-gray-300 hover:bg-gray-200 dark:hover:bg-gray-600'
              }`}
            >
              All Income
            </button>
            <button
              onClick={() => setTransactionFilter('expense')}
              className={`px-3 py-1.5 rounded-lg text-sm font-medium transition-colors ${
                transactionFilter === 'expense'
                  ? 'bg-red-500 text-white'
                  : 'bg-gray-100 dark:bg-gray-700 text-gray-700 dark:text-gray-300 hover:bg-gray-200 dark:hover:bg-gray-600'
              }`}
            >
              All Outgoings
            </button>
          </div>
          
          <div className="flex flex-col gap-3">
            {/* Date Range */}
            <div className="flex flex-wrap gap-2 items-center">
              <CalendarIcon className="text-gray-400 hidden sm:block" size={18} />
              {/* dd/mm/yyyy everywhere — a native date input renders in the
                  browser's locale, not the app's. */}
              <div className="flex flex-wrap gap-2 items-center flex-1">
                <div className="flex-1 min-w-[130px]">
                  <DatePicker
                    size="sm"
                    value={fromDate}
                    onChange={setFromDate}
                    className="border border-gray-300 dark:border-gray-600 rounded-lg dark:bg-gray-700 dark:text-white text-sm"
                    aria-label="Filter from date"
                  />
                </div>
                <span className="text-gray-500 dark:text-gray-400 text-sm">to</span>
                <div className="flex-1 min-w-[130px]">
                  <DatePicker
                    size="sm"
                    value={toDate}
                    onChange={setToDate}
                    className="border border-gray-300 dark:border-gray-600 rounded-lg dark:bg-gray-700 dark:text-white text-sm"
                    aria-label="Filter to date"
                  />
                </div>
              </div>
            </div>
            
            {/* Search */}
            <div className="relative">
              <SearchIcon className="absolute left-3 top-1/2 transform -translate-y-1/2 text-gray-400" size={18} />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search transactions..."
                spellCheck={false}
                autoCapitalize="none"
                className="w-full pl-9 pr-3 py-1.5 border border-gray-300 dark:border-gray-600 rounded-lg dark:bg-gray-700 dark:text-white text-sm"
              />
              {searchQuery && (
                <button
                  onClick={() => setSearchQuery('')}
                  className="absolute right-3 top-1/2 transform -translate-y-1/2 text-gray-400 hover:text-gray-600 dark:hover:text-gray-200"
                  title="Clear search"
                >
                  <XCircleIcon size={18} />
                </button>
              )}
            </div>
          </div>
          
          {/* Summary */}
          <div className="grid grid-cols-3 gap-4 text-sm">
            <div>
              <span className="text-gray-500 dark:text-gray-400">
                {categoryName.toLowerCase().includes('transfer') ? 'Money In:' : 'Income:'}
              </span>
              <span className="ml-2 font-medium text-green-600 dark:text-green-400">
                {formatCurrency(totals.income)}
              </span>
            </div>
            <div>
              <span className="text-gray-500 dark:text-gray-400">
                {categoryName.toLowerCase().includes('transfer') ? 'Money Out:' : 'Expense:'}
              </span>
              <span className="ml-2 font-medium text-red-600 dark:text-red-400">
                {formatCurrency(totals.expense)}
              </span>
            </div>
            <div>
              <span className="text-gray-500 dark:text-gray-400">Net:</span>
              <span className={`ml-2 font-medium ${
                categoryName.toLowerCase().includes('transfer') && Math.abs(totals.net) < 0.01 
                  ? 'text-green-600 dark:text-green-400' 
                  : totals.net >= 0 
                  ? 'text-green-600 dark:text-green-400' 
                  : 'text-red-600 dark:text-red-400'
              }`}>
                {formatCurrency(totals.net)}
                {categoryName.toLowerCase().includes('transfer') && Math.abs(totals.net) < 0.01 && ' ✓'}
              </span>
            </div>
          </div>
          {totals.leftOut > 0 && (
            <p className="mt-2 text-xs text-gray-500 dark:text-gray-400">
              {formatCount(totals.leftOut)} in another currency not counted, because there is no exchange rate just now.
            </p>
          )}
        </div>
        
        {/* Transactions List */}
        <div className="flex-1 overflow-y-auto px-6 py-4">
          {filteredTransactions.length === 0 ? (
            <div className="text-center py-12">
              <p className="text-gray-500 dark:text-gray-400 text-lg">
                {searchQuery ? `No transactions matching "${searchQuery}"` : 
                 fromDate || toDate || transactionFilter !== 'all' ? 'No matching transactions found' : 
                 'No transactions in this category'}
              </p>
              {searchQuery && (
                <p className="text-sm text-gray-400 dark:text-gray-500 mt-2">
                  Try searching for partial words, amounts, or account names
                </p>
              )}
              {(fromDate || toDate || transactionFilter !== 'all') && !searchQuery && (
                <p className="text-sm text-gray-400 dark:text-gray-500 mt-2">
                  Try adjusting your filters or date range
                </p>
              )}
            </div>
          ) : (
            <>
              {searchQuery && (
                <div className="mb-3 text-sm text-gray-600 dark:text-gray-400">
                  Found {filteredTransactions.length} transaction{filteredTransactions.length !== 1 ? 's' : ''} matching "{searchQuery}"
                </div>
              )}
            <div className="space-y-2">
              {filteredTransactions.map(transaction => {
                return (
                  <button
                    key={transaction.id}
                    type="button"
                    onClick={() => {
                      // A split line belongs to its parent transaction — the
                      // editor opens THAT (with all its split lines loaded).
                      const target = transaction.isSplitLine
                        ? transactions.find(t => t.id === transaction.splitParentId)
                        : transaction;
                      if (target) {
                        setEditingTransaction(target);
                      }
                    }}
                    title={transaction.isSplitLine
                      ? 'Part of a split transaction — opens the full transaction to edit its splits'
                      : 'Edit or re-categorise this transaction'}
                    className="w-full text-left flex items-center justify-between p-3 bg-gray-50 dark:bg-gray-700 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-600 transition-colors cursor-pointer"
                  >
                    <div className="flex-1">
                      <div className="flex items-start justify-between">
                        <div>
                          <span className="block font-medium text-gray-900 dark:text-white">
                            {transaction.description}
                            {transaction.isSplitLine && (
                              /* "split" describes a settled row rather than
                                 asking for anything, so it takes no colour
                                 (ruling, 28 Aug 2026). Dark is gray-300, not
                                 the status pair's gray-400: this row's ground
                                 is a gray-700 card, where gray-400 measures
                                 3.9:1 and this text is xs. */
                              <span className="ml-2 align-middle text-xs font-medium italic text-gray-600 dark:text-gray-300">
                                split
                              </span>
                            )}
                          </span>
                          <span className="block text-sm text-gray-500 dark:text-gray-400 mt-0.5">
                            {formatShortDate(transaction.date)} • {accountName(transaction.accountId)}
                          </span>
                        </div>
                        <div className="text-right ml-4">
                          <span className={`block font-medium ${
                            transaction.type === 'income' || (transaction.type === 'transfer' && transaction.amount > 0)
                              ? 'text-green-600 dark:text-green-400'
                              : 'text-red-600 dark:text-red-400'
                          }`}>
                            {transaction.amount >= 0 ? '+' : '-'}
                            {moneyOf(Math.abs(transaction.amount), transaction.accountId)}
                          </span>
                          <span className="block text-xs text-gray-500 dark:text-gray-400 mt-0.5">
                            {transaction.type === 'transfer' ? `transfer (${transaction.amount > 0 ? 'in' : 'out'})` : transaction.type}
                          </span>
                        </div>
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
            </>
          )}
        </div>
        
        {/* Footer */}
        <div className="px-6 py-4 border-t border-gray-200 dark:border-gray-700">
          <div className="flex justify-between items-center">
            <p className="text-sm text-gray-500 dark:text-gray-400">
              Showing {filteredTransactions.length} of {categoryTransactions.length} transactions
            </p>
            <button
              onClick={onClose}
              className="px-4 py-2 bg-gray-200 dark:bg-gray-700 text-gray-700 dark:text-gray-300 rounded-lg hover:bg-gray-300 dark:hover:bg-gray-600"
            >
              Close
            </button>
          </div>
        </div>
      </div>

      {/* Full editor for the clicked row — portals to document.body, so it
          stacks above this modal. */}
      {editingTransaction && (
        <EditTransactionModal
          isOpen
          onClose={() => setEditingTransaction(null)}
          transaction={editingTransaction}
        />
      )}
    </div>
  );
}