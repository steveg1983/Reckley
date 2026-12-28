import React, { useState, useMemo } from 'react';
import { useApp } from '../contexts/AppContextSupabase';
import { expandSplitTransactions } from '../utils/transactionSplits';
import { buildCategoryNameLookup } from '../utils/categoryNames';
import { Modal } from './common/Modal';
import DatePicker from './common/DatePicker';
import { formatDateForInput, formatShortDate } from '../utils/dateFormatter';
import {
  DownloadIcon,
  FileTextIcon,
  SettingsIcon,
  CalendarIcon,
  TagIcon,
  WalletIcon,
  PieChartIcon,
  BarChart3Icon,
  ArrowRightLeftIcon
} from './icons';
// Dynamic import of XLSX to reduce bundle size
let XLSX: typeof import('xlsx') | null = null;
import { toDecimal } from '../utils/decimal';
import { buildCategoryKindLookup, classifyFlow } from '../utils/incomeExpense';
import type { Transaction } from '../types';
import { formatDecimal } from '../utils/decimal-format';
import { compareText } from '../utils/localeFormat';
import { tellUser } from '../utils/askUser';

interface ExcelExportProps {
  isOpen: boolean;
  onClose: () => void;
}

interface ExportOptions {
  transactions: boolean;
  accounts: boolean;
  budgets: boolean;
  categories: boolean;
  summary: boolean;
  dateRange: {
    start: Date | null;
    end: Date | null;
  };
  /**
   * Only the groupings that have a branch behind them. 'account' used to be
   * offered here and fell through to no grouping at all, so picking it changed
   * nothing about the file.
   */
  groupBy: 'none' | 'month' | 'category';
  formatting: {
    /**
     * The one formatting switch that does something: an Excel autofilter is a
     * sheet-level property (`!autofilter`) the community build honours.
     *
     * "Highlight negative values", "Zebra striping", a currency format and a
     * date format were offered alongside it and read by nothing — per-cell
     * styling needs the paid SheetJS build, which this project does not use.
     */
    autoFilter: boolean;
  };
}

export default function ExcelExport({ isOpen, onClose }: ExcelExportProps): React.JSX.Element {
  const { transactions: rawTransactions, transactionSplits, accounts, budgets, categories } = useApp();
  // Exports work on the split-EXPANDED view: a split parent becomes one row
  // per line, so category columns and breakdowns are correct and totals
  // still sum exactly (lines sum to the parent by the DB invariant).
  const transactions = useMemo(
    () => expandSplitTransactions(rawTransactions, transactionSplits),
    [rawTransactions, transactionSplits]
  );
  // Transactions and budgets store category IDS. A UUID in a spreadsheet cell
  // is worthless to the person reading it, so every Category column resolves
  // through the one shared naming rule.
  const categoryName = useMemo(() => buildCategoryNameLookup(categories), [categories]);

  // Income/expense by CATEGORY semantics (utils/incomeExpense): a refund
  // filed under an expense category nets spending down instead of counting
  // as income. Decimal accumulation throughout — exports are financial
  // documents.
  const categoryKinds = useMemo(() => buildCategoryKindLookup(categories), [categories]);
  const flowTotals = (rows: Transaction[]): { income: number; expenses: number } => {
    let income = toDecimal(0);
    let expenses = toDecimal(0);
    for (const t of rows) {
      const kind = classifyFlow(t, categoryKinds);
      if (kind === 'income') income = income.plus(toDecimal(t.amount));
      else if (kind === 'expense') expenses = expenses.plus(toDecimal(t.amount).negated());
    }
    return { income: income.toNumber(), expenses: expenses.toNumber() };
  };
  const [isExporting, setIsExporting] = useState(false);
  
  const [options, setOptions] = useState<ExportOptions>({
    transactions: true,
    accounts: true,
    budgets: true,
    categories: true,
    summary: true,
    dateRange: {
      start: new Date(new Date().getFullYear(), new Date().getMonth(), 1),
      end: new Date()
    },
    groupBy: 'none',
    formatting: {
      autoFilter: true
    }
  });

  const filterTransactionsByDate = (transactions: Transaction[]) => {
    if (!options.dateRange.start || !options.dateRange.end) return transactions;
    
    return transactions.filter(t => {
      const tDate = t.date instanceof Date ? t.date : new Date(t.date);
      return tDate >= options.dateRange.start! && tDate <= options.dateRange.end!;
    });
  };

  const generateSummaryData = () => {
    const filtered = filterTransactionsByDate(transactions);
    const { income, expenses } = flowTotals(filtered);

    const categoryBreakdown = categories.map(cat => {
      // Transactions store category IDS — the old name match silently
      // returned nothing for every real category.
      const catTransactions = filtered.filter(t => t.category === cat.id);
      const totals = flowTotals(catTransactions);
      return {
        Category: cat.name,
        Income: totals.income,
        Expenses: totals.expenses,
        Net: toDecimal(totals.income).minus(toDecimal(totals.expenses)).toNumber(),
        'Transaction Count': catTransactions.length
      };
    });

    const accountSummary = accounts.map(acc => ({
      'Account Name': acc.name,
      Type: acc.type,
      Balance: toDecimal(acc.balance).toNumber(),
      Currency: acc.currency,
      Institution: acc.institution || ''
    }));

    // Phase 0 (the disclosure ruling, 22 Aug §2): the file's own Currency
    // column proves the accounts can differ, and every total above sums them
    // unit-for-unit. A spreadsheet outlives the app's caveats, so the sheet
    // itself says so — until the exports' conversion phase. Nothing for a
    // single-currency ledger.
    const currencies = new Set(accounts.map(acc => acc.currency).filter(Boolean));
    const overview: Array<{ Metric: string; Value: number | string }> = [
      { Metric: 'Total Income', Value: income },
      { Metric: 'Total Expenses', Value: expenses },
      { Metric: 'Net Income', Value: toDecimal(income).minus(toDecimal(expenses)).toNumber() },
      { Metric: 'Transaction Count', Value: filtered.length },
      // Through the house formatter like every other date (4 Sep 2026 ruling).
      // These two were left behind by the locale sweep because `formatShortDate`
      // answers '' for a missing date where the optional chain used to print the
      // literal word "undefined" — which was never wanted: a spreadsheet cell
      // reading "undefined - 31/12/2024" is a latent defect, not a behaviour to
      // preserve. A blank half says the half is missing, which is the truth.
      { Metric: 'Date Range', Value: `${formatShortDate(options.dateRange.start)} - ${formatShortDate(options.dateRange.end)}` }
    ];
    if (currencies.size > 1) {
      overview.push({
        Metric: 'Note',
        Value: 'Totals mix currencies: amounts in another currency are counted unit-for-unit, not converted.',
      });
    }

    return {
      overview,
      categoryBreakdown,
      accountSummary
    };
  };

  const createStyledWorkbook = () => {
    if (!XLSX) throw new Error('XLSX not loaded');
    const wb = XLSX.utils.book_new();
    
    // Summary Sheet
    if (options.summary) {
      const summaryData = generateSummaryData();
      const ws = XLSX.utils.json_to_sheet(summaryData.overview);
      
      // Add category breakdown below overview
      XLSX.utils.sheet_add_json(ws, summaryData.categoryBreakdown, { origin: 'A8' });
      
      // Add account summary
      XLSX.utils.sheet_add_json(ws, summaryData.accountSummary, { origin: 'A' + (8 + summaryData.categoryBreakdown.length + 2) });
      
      // Apply styles
      if (options.formatting.autoFilter) {
        ws['!autofilter'] = { ref: 'A8:E' + (8 + summaryData.categoryBreakdown.length - 1) };
      }
      
      XLSX.utils.book_append_sheet(wb, ws, 'Summary');
    }
    
    // Transactions Sheet
    if (options.transactions) {
      const filtered = filterTransactionsByDate(transactions);
      interface TransactionRow {
        Date: string;
        Description: string;
        Category: string;
        Type: string;
        Amount: number | string;
        Account: string;
        Tags?: string;
        Notes?: string;
        Cleared?: string;
      }
      
      // One definition of a transaction row, so a column cannot mean one thing
      // grouped and another ungrouped.
      const toRow = (t: Transaction): TransactionRow => {
        const tDate = t.date instanceof Date ? t.date : new Date(t.date);
        return {
          Date: formatShortDate(tDate),
          Description: t.description,
          Category: categoryName(t.category),
          Type: t.type,
          Amount: toDecimal(t.amount).toNumber(),
          Account: accounts.find(a => a.id === t.accountId)?.name || 'Unknown',
          Tags: t.tags?.join(', ') || '',
          Notes: t.notes || '',
          Cleared: t.cleared ? 'Yes' : 'No'
        };
      };
      // Subtotals in Decimal: these are the figures a reader adds up by eye
      // against the rows above them.
      const subtotal = (rows: Transaction[]): number =>
        rows.reduce((sum, t) => sum.plus(toDecimal(t.amount)), toDecimal(0)).toNumber();
      const blankRow: TransactionRow = { Date: '', Description: '', Category: '', Type: '', Amount: '', Account: '' };

      let transactionData: TransactionRow[] = [];

      if (options.groupBy === 'month') {
        // Group by month
        const grouped = filtered.reduce((acc, t) => {
          const tDate = t.date instanceof Date ? t.date : new Date(t.date);
          const monthKey = `${tDate.getFullYear()}-${String(tDate.getMonth() + 1).padStart(2, '0')}`;
          if (!acc[monthKey]) acc[monthKey] = [];
          acc[monthKey].push(t);
          return acc;
        }, {} as Record<string, Transaction[]>);

        Object.entries(grouped).sort().forEach(([month, trans]) => {
          transactionData.push({ ...blankRow, Date: month, Description: 'MONTH TOTAL' });
          trans.forEach(t => transactionData.push(toRow(t)));
          transactionData.push({ ...blankRow, Description: 'Subtotal', Amount: subtotal(trans) });
          transactionData.push(blankRow);
        });
      } else if (options.groupBy === 'category') {
        // Group by category — keyed by id (what the rows hold), ordered and
        // headed by NAME (what the reader needs).
        const grouped = filtered.reduce((acc, t) => {
          if (!acc[t.category]) acc[t.category] = [];
          acc[t.category].push(t);
          return acc;
        }, {} as Record<string, Transaction[]>);

        Object.entries(grouped)
          .sort(([a], [b]) => compareText(categoryName(a), categoryName(b)))
          .forEach(([category, trans]) => {
            transactionData.push({ ...blankRow, Description: `CATEGORY: ${categoryName(category)}` });
            trans.forEach(t => transactionData.push(toRow(t)));
            transactionData.push({ ...blankRow, Description: 'Subtotal', Amount: subtotal(trans) });
            transactionData.push(blankRow);
          });
      } else {
        // No grouping
        transactionData = filtered.map(toRow);
      }
      
      const ws = XLSX.utils.json_to_sheet(transactionData);
      
      // Apply column widths
      ws['!cols'] = [
        { wch: 12 }, // Date
        { wch: 30 }, // Description
        { wch: 15 }, // Category
        { wch: 10 }, // Type
        { wch: 12 }, // Amount
        { wch: 20 }, // Account
        { wch: 20 }, // Tags
        { wch: 30 }, // Notes
        { wch: 8 }   // Cleared
      ];
      
      if (options.formatting.autoFilter && transactionData.length > 0) {
        ws['!autofilter'] = { ref: `A1:I${transactionData.length}` };
      }
      
      XLSX.utils.book_append_sheet(wb, ws, 'Transactions');
    }
    
    // Accounts Sheet
    if (options.accounts) {
      const accountData = accounts.map(acc => {
        const accTransactions = transactions.filter(t => t.accountId === acc.id);
        const { income, expenses } = flowTotals(accTransactions);

        return {
          Name: acc.name,
          Type: acc.type,
          Balance: toDecimal(acc.balance).toNumber(),
          Currency: acc.currency,
          Institution: acc.institution || '',
          'Total Income': income,
          'Total Expenses': expenses,
          'Net Change': toDecimal(income).minus(toDecimal(expenses)).toNumber(),
          'Transaction Count': accTransactions.length,
          'Last Updated': formatShortDate(acc.lastUpdated instanceof Date ? acc.lastUpdated : new Date(acc.lastUpdated))
        };
      });
      
      const ws = XLSX.utils.json_to_sheet(accountData);
      ws['!cols'] = [
        { wch: 20 }, // Name
        { wch: 12 }, // Type
        { wch: 15 }, // Balance
        { wch: 10 }, // Currency
        { wch: 20 }, // Institution
        { wch: 15 }, // Total Income
        { wch: 15 }, // Total Expenses
        { wch: 15 }, // Net Change
        { wch: 15 }, // Transaction Count
        { wch: 15 }  // Last Updated
      ];
      
      if (options.formatting.autoFilter) {
        ws['!autofilter'] = { ref: `A1:J${accountData.length}` };
      }
      
      XLSX.utils.book_append_sheet(wb, ws, 'Accounts');
    }
    
    // Budgets Sheet
    if (options.budgets) {
      const budgetData = budgets.map(budget => {
        const now = new Date();
        // Money-style netting: a refund filed to the budget's category
        // reduces spend (never a type filter — refunds arrive as income-typed
        // rows). Clamped at zero if refunds exceed spending this month.
        const netSpent = transactions
          .filter(t => {
            const tDate = t.date instanceof Date ? t.date : new Date(t.date);
            return t.type !== 'transfer' &&
              t.category === budget.categoryId &&
              tDate.getMonth() === now.getMonth() &&
              tDate.getFullYear() === now.getFullYear();
          })
          .reduce((sum, t) => sum.minus(toDecimal(t.amount)), toDecimal(0));
        const spent = netSpent.isNegative() ? toDecimal(0) : netSpent;

        const budgetAmount = toDecimal(budget.amount);
        const remaining = budgetAmount.minus(spent);
        const percentUsed = budgetAmount.greaterThan(0)
          ? spent.dividedBy(budgetAmount).times(100).toNumber()
          : 0;

        return {
          Category: categoryName(budget.categoryId),
          'Budget Amount': budgetAmount.toNumber(),
          Spent: spent.toNumber(),
          Remaining: remaining.toNumber(),
          '% Used': `${formatDecimal(percentUsed, 1)}%`,
          Status: remaining.isNegative() ? 'Over Budget' : percentUsed > 80 ? 'Warning' : 'On Track'
        };
      });
      
      const ws = XLSX.utils.json_to_sheet(budgetData);
      ws['!cols'] = [
        { wch: 20 }, // Category
        { wch: 15 }, // Budget Amount
        { wch: 15 }, // Spent
        { wch: 15 }, // Remaining
        { wch: 10 }, // % Used
        { wch: 12 }  // Status
      ];
      
      if (options.formatting.autoFilter) {
        ws['!autofilter'] = { ref: `A1:F${budgetData.length}` };
      }
      
      XLSX.utils.book_append_sheet(wb, ws, 'Budgets');
    }
    
    // Categories Sheet
    if (options.categories) {
      const categoryData = categories.map(cat => {
        // Transactions (and budgets) reference category IDS, not names.
        const catTransactions = transactions.filter(t => t.category === cat.id);
        const { income, expenses } = flowTotals(catTransactions);

        const budget = budgets.find(b => b.categoryId === cat.id);

        return {
          Name: cat.name,
          Icon: cat.icon,
          Color: cat.color,
          'Total Income': income,
          'Total Expenses': expenses,
          'Net Amount': toDecimal(income).minus(toDecimal(expenses)).toNumber(),
          'Transaction Count': catTransactions.length,
          'Budget Amount': budget ? toDecimal(budget.amount).toNumber() : 0,
          'Budget vs Actual': budget ? toDecimal(expenses).minus(toDecimal(budget.amount)).toNumber() : 0
        };
      });
      
      const ws = XLSX.utils.json_to_sheet(categoryData);
      ws['!cols'] = [
        { wch: 20 }, // Name
        { wch: 10 }, // Icon
        { wch: 10 }, // Color
        { wch: 15 }, // Total Income
        { wch: 15 }, // Total Expenses
        { wch: 15 }, // Net Amount
        { wch: 15 }, // Transaction Count
        { wch: 15 }, // Budget Amount
        { wch: 15 }  // Budget vs Actual
      ];
      
      if (options.formatting.autoFilter) {
        ws['!autofilter'] = { ref: `A1:I${categoryData.length}` };
      }
      
      XLSX.utils.book_append_sheet(wb, ws, 'Categories');
    }
    
    return wb;
  };

  const handleExport = async () => {
    try {
      // Load XLSX dynamically only when needed
      if (!XLSX) {
        setIsExporting(true);
        const module = await import('xlsx');
        XLSX = module.default ?? module;
      }
      
      const wb = createStyledWorkbook();
      const filename = `reckley-export-${new Date().toISOString().split('T')[0]}.xlsx`;
      XLSX.writeFile(wb, filename);
      onClose();
    } catch (error) {
      console.error('Failed to export Excel file:', error);
      tellUser('The spreadsheet was not made', 'Nothing was downloaded. Please try again.');
    } finally {
      setIsExporting(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Export to Excel"
      size="lg"
    >
      <div className="p-6">
        <div className="space-y-6">
          {/* Export Options */}
          <div>
            <h3 className="text-lg font-medium mb-3 flex items-center gap-2">
              <FileTextIcon size={20} />
              Select Data to Export
            </h3>
            <div className="space-y-2">
              {[
                { key: 'transactions', label: 'Transactions', icon: <ArrowRightLeftIcon /> },
                { key: 'accounts', label: 'Accounts', icon: <WalletIcon /> },
                { key: 'budgets', label: 'Budgets', icon: <PieChartIcon /> },
                { key: 'categories', label: 'Categories', icon: <TagIcon /> },
                { key: 'summary', label: 'Summary Report', icon: <BarChart3Icon /> }
              ].map(({ key, label, icon }) => (
                <label key={key} className="flex items-center gap-3 p-2 rounded hover:bg-gray-50 
                                          dark:hover:bg-gray-800 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={options[key as keyof ExportOptions] as boolean}
                    onChange={(e) => setOptions({
                      ...options,
                      [key]: e.target.checked
                    })}
                    className="rounded"
                  />
                  <span className="flex items-center gap-2">
                    {icon}
                    {label}
                  </span>
                </label>
              ))}
            </div>
          </div>

          {/* Date Range */}
          <div>
            <h3 className="text-lg font-medium mb-3 flex items-center gap-2">
              <CalendarIcon size={20} />
              Date Range (for transactions)
            </h3>
            <div className="grid grid-cols-2 gap-4">
              {/* dd/mm/yyyy everywhere — a native date input renders in the
                  browser's locale, not the app's. */}
              <div>
                <label className="block text-sm font-medium mb-1" htmlFor="excel-export-start-date">Start Date</label>
                <DatePicker
                  id="excel-export-start-date"
                  value={formatDateForInput(options.dateRange.start)}
                  onChange={(val) => setOptions({
                    ...options,
                    dateRange: {
                      ...options.dateRange,
                      start: val ? new Date(val) : null
                    }
                  })}
                  className="border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-800"
                />
              </div>
              <div>
                <label className="block text-sm font-medium mb-1" htmlFor="excel-export-end-date">End Date</label>
                <DatePicker
                  id="excel-export-end-date"
                  value={formatDateForInput(options.dateRange.end)}
                  onChange={(val) => setOptions({
                    ...options,
                    dateRange: {
                      ...options.dateRange,
                      end: val ? new Date(val) : null
                    }
                  })}
                  className="border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-800"
                />
              </div>
            </div>
          </div>

          {/* Grouping Options */}
          <div>
            <h3 className="text-lg font-medium mb-3 flex items-center gap-2">
              <SettingsIcon size={20} />
              Transaction Grouping
            </h3>
            <select
              aria-label="Transaction grouping"
              value={options.groupBy}
              onChange={(e) => setOptions({
                ...options,
                groupBy: e.target.value as ExportOptions['groupBy']
              })}
              className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg
                       bg-white dark:bg-gray-800"
            >
              <option value="none">No Grouping</option>
              <option value="month">Group by Month</option>
              <option value="category">Group by Category</option>
            </select>
          </div>

          {/* Formatting Options */}
          <div>
            <h3 className="text-lg font-medium mb-3">Formatting Options</h3>
            <div className="space-y-2">
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={options.formatting.autoFilter}
                  onChange={(e) => setOptions({
                    ...options,
                    formatting: {
                      ...options.formatting,
                      autoFilter: e.target.checked
                    }
                  })}
                  className="rounded"
                />
                <span className="text-sm">Enable auto-filters</span>
              </label>
            </div>
          </div>
        </div>

        {/* Actions */}
        <div className="flex justify-end gap-3 mt-6 pt-6 border-t border-gray-200 dark:border-gray-700">
          <button
            onClick={onClose}
            className="px-4 py-2 text-gray-700 dark:text-gray-300 hover:bg-gray-100 
                     dark:hover:bg-gray-700 rounded-lg"
          >
            Cancel
          </button>
          <button
            onClick={handleExport}
            /* Named, not positional: the old `Object.values(options).slice(0, 5)`
               meant that reordering a field in the interface silently changed
               which switches enabled the button. */
            disabled={
              !(options.transactions || options.accounts || options.budgets ||
                options.categories || options.summary) || isExporting
            }
            className="flex items-center gap-2 px-4 py-2 bg-[#1a2332] text-white rounded-lg
                     hover:bg-[#2d3a4d] disabled:opacity-50 disabled:cursor-not-allowed"
          >
            <DownloadIcon size={20} />
            {isExporting ? 'Loading...' : 'Export to Excel'}
          </button>
        </div>
      </div>
    </Modal>
  );
}
