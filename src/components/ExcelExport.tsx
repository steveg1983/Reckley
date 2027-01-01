import React, { useState, useMemo } from 'react';
import { useApp } from '../contexts/AppContextSupabase';
import { expandSplitTransactions } from '../utils/transactionSplits';
import { buildCategoryNameLookup } from '../utils/categoryNames';
import { Modal } from './common/Modal';
import DatePicker from './common/DatePicker';
import { formatDateForInput, formatShortDate, isDayWithin } from '../utils/dateFormatter';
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
import { computeIncomeExpense } from '../utils/incomeExpense';
import { evaluateBudgets } from '../utils/budgetEvaluation';
import { foreignCurrencyAccountIds } from '../utils/budgetSpending';
import { useCurrencyDecimal } from '../hooks/useCurrencyDecimal';
import { useFlowConvert, useTotalsConvert } from '../hooks/useFlowConvert';
import { useNetWorthConversion } from '../hooks/useNetWorthConversion';
import { leftOutOfTotals } from '../utils/ratesWords';
import { useHistoricalAccounts } from '../hooks/useHistoricalAccounts';
import type { Transaction } from '../types';
import { formatDecimal } from '../utils/decimal-format';
import { compareText } from '../utils/localeFormat';
import { tellUser } from '../utils/askUser';
import { saveFile } from '../utils/saveFile';
import { spreadsheetFile } from '../utils/spreadsheetFile';
import { todayIsoDay } from '../utils/futureDate';
import { ledgerDate, ledgerDayOf } from '../utils/dayKey';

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

  // Closed accounts too: their rows are in the file.
  const everyAccount = useHistoricalAccounts(accounts);
  const accountOf = useMemo(() => new Map(everyAccount.map(account => [account.id, account])), [everyAccount]);
  // The Budgets sheet leaves a payment with no rate out by itself.
  const budgetConvert = useFlowConvert(everyAccount);
  // Everywhere else it is in no total, and the notes name its currency.
  const convert = useTotalsConvert(everyAccount);
  const { undated } = useNetWorthConversion(everyAccount, { range: { from: null, to: null } });
  const { displayCurrency } = useCurrencyDecimal();
  const currencyOf = (t: Transaction): string => accountOf.get(t.accountId)?.currency || displayCurrency;

  // Income and spending by CATEGORY, as the reports count them: a refund filed
  // to a spending category reduces it, and transfers are neither. In one
  // currency, or with `native` in the rows' own.
  const flowTotals = (rows: Transaction[], native = false): { income: number; expenses: number } => {
    const flows = computeIncomeExpense(rows, [], categories, { convert: native ? undefined : convert });
    return {
      income: flows.income.toDecimalPlaces(2).toNumber(),
      expenses: flows.expenses.toDecimalPlaces(2).toNumber()
    };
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

  const filterTransactionsByDate = (transactions: Transaction[]) =>
    transactions.filter(t => isDayWithin(ledgerDayOf(t.date), options.dateRange.start, options.dateRange.end));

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
    if (filtered.some(t => currencyOf(t) !== displayCurrency)) {
      overview.push({
        Metric: 'Note',
        Value: `Totals are in ${displayCurrency}. Other currencies are converted at each day's rate.`,
      });
      const noRate = undated.filter(currency => filtered.some(t => currencyOf(t) === currency));
      if (noRate.length > 0) overview.push({ Metric: 'Note', Value: leftOutOfTotals(noRate, false) });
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
        Currency: string;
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
          Currency: currencyOf(t),
          Account: accountOf.get(t.accountId)?.name || 'Unknown',
          Tags: t.tags?.join(', ') || '',
          Notes: t.notes || '',
          Cleared: t.cleared ? 'Yes' : 'No'
        };
      };
      // Subtotals in Decimal: these are the figures a reader adds up by eye
      // against the rows above them.
      // In the rows' own currency when they share one, converted when they do
      // not, and left empty when there is no rate to convert them with.
      const subtotal = (rows: Transaction[]): Pick<TransactionRow, 'Amount' | 'Currency'> => {
        const currencies = new Set(rows.map(currencyOf));
        const shared = currencies.size === 1 ? [...currencies][0] : null;
        if (shared === null && undated.some(currency => currencies.has(currency))) return { Amount: '', Currency: 'Mixed' };
        const total = rows.reduce((sum, t) => {
          const factor = shared === null ? (convert?.(t) ?? null) : null;
          return sum.plus(factor === null ? toDecimal(t.amount) : toDecimal(t.amount).times(factor));
        }, toDecimal(0));
        return { Amount: total.toDecimalPlaces(2).toNumber(), Currency: shared ?? displayCurrency };
      };
      const blankRow: TransactionRow = { Date: '', Description: '', Category: '', Type: '', Amount: '', Currency: '', Account: '' };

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
          transactionData.push({ ...blankRow, Description: 'Subtotal', ...subtotal(trans) });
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
            transactionData.push({ ...blankRow, Description: 'Subtotal', ...subtotal(trans) });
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
        { wch: 10 }, // Currency
        { wch: 20 }, // Account
        { wch: 20 }, // Tags
        { wch: 30 }, // Notes
        { wch: 8 }   // Cleared
      ];
      
      if (options.formatting.autoFilter && transactionData.length > 0) {
        ws['!autofilter'] = { ref: `A1:J${transactionData.length}` };
      }
      
      XLSX.utils.book_append_sheet(wb, ws, 'Transactions');
    }
    
    // Accounts Sheet
    if (options.accounts) {
      const accountData = accounts.map(acc => {
        const accTransactions = transactions.filter(t => t.accountId === acc.id);
        const { income, expenses } = flowTotals(accTransactions, true);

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
      // The Budget page's own evaluation, over each budget's whole period. This
      // sheet used to set one calendar month's spending, in the budget's own
      // category alone, against the amount whatever its period: a yearly budget
      // read as a twelfth spent.
      const active = budgets.filter(budget => budget.isActive);
      const budgetData = evaluateBudgets(active, {
        transactions: rawTransactions,
        transactionSplits,
        categories,
        budgets: active,
        foreignAccountIds: foreignCurrencyAccountIds(everyAccount, displayCurrency),
        convert: budgetConvert,
      }).map(entry => ({
        Category: categoryName(entry.categoryId),
        Period: entry.window.label,
        From: formatShortDate(entry.window.start),
        To: formatShortDate(entry.window.end),
        'Budget Amount': entry.effectiveAmount.toNumber(),
        Spent: entry.spent.toDecimalPlaces(2).toNumber(),
        Remaining: entry.remaining.toDecimalPlaces(2).toNumber(),
        '% Used': `${formatDecimal(entry.percentage, 1)}%`,
        Status: entry.remaining.isNegative() ? 'Over Budget' : entry.percentage > 80 ? 'Warning' : 'On Track'
      }));
      
      const ws = XLSX.utils.json_to_sheet(budgetData);
      ws['!cols'] = [
        { wch: 20 }, // Category
        { wch: 12 }, // Period
        { wch: 12 }, // From
        { wch: 12 }, // To
        { wch: 15 }, // Budget Amount
        { wch: 15 }, // Spent
        { wch: 15 }, // Remaining
        { wch: 10 }, // % Used
        { wch: 12 }  // Status
      ];
      
      if (options.formatting.autoFilter) {
        ws['!autofilter'] = { ref: `A1:I${budgetData.length}` };
      }
      
      XLSX.utils.book_append_sheet(wb, ws, 'Budgets');
    }
    
    // Categories Sheet
    if (options.categories) {
      const categoryData = categories.map(cat => {
        // Transactions (and budgets) reference category IDS, not names.
        const catTransactions = transactions.filter(t => t.category === cat.id);
        const { income, expenses } = flowTotals(catTransactions);

        return {
          Name: cat.name,
          Icon: cat.icon,
          Color: cat.color,
          'Total Income': income,
          'Total Expenses': expenses,
          'Net Amount': toDecimal(income).minus(toDecimal(expenses)).toNumber(),
          'Transaction Count': catTransactions.length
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
        const module = await import('xlsx/dist/xlsx.mini.min.js');
        XLSX = module.default ?? module;
      }
      
      const wb = createStyledWorkbook();
      const filename = `reckley-export-${todayIsoDay()}.xlsx`;
      const saved = await saveFile(
        spreadsheetFile(XLSX.write(wb, { type: 'array', bookType: 'xlsx' })),
        filename
      );
      if (saved) onClose();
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
                      start: val ? ledgerDate(val) : null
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
                      end: val ? ledgerDate(val) : null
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
