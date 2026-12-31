import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { generatePDFReport, generateSimplePDFReport, generateDataExportPDF } from '../pdfExport';
import { toDecimal } from '../decimal';
import type { DataExportTransaction } from '../pdfExport';
import type { Transaction, Account } from '../../types';

// Mock jsPDF
const mockSave = vi.fn((_file: Blob, _fileName: string) => Promise.resolve(true));
vi.mock('../saveFile', () => ({ saveFile: (file: Blob, fileName: string) => mockSave(file, fileName) }));
const mockAddPage = vi.fn();
const mockText = vi.fn();
const mockSetFontSize = vi.fn();
const mockSetTextColor = vi.fn();
const mockSetFillColor = vi.fn();
const mockRect = vi.fn();
const mockAddImage = vi.fn();

/**
 * jsPDF wraps text with the real font's metrics, which jsdom has no fonts to
 * provide — so this stands in with a plain word wrap at the same width. The
 * missing measurement is what is replaced; every line below is the real note.
 */
const mockSplitTextToSize = vi.fn((text: string, maxWidth: number): string[] => {
  const charsPerLine = Math.max(1, Math.floor(maxWidth / 1.6));
  const lines: string[] = [];
  let line = '';
  for (const word of text.split(' ')) {
    if (line.length === 0) line = word;
    else if (line.length + 1 + word.length <= charsPerLine) line += ` ${word}`;
    else {
      lines.push(line);
      line = word;
    }
  }
  if (line.length > 0) lines.push(line);
  return lines;
});

/** Everything the PDF printed, in order — what a reader would actually see. */
const printedText = (): string =>
  mockText.mock.calls
    .map(call => call[0])
    .filter((value): value is string => typeof value === 'string')
    .join(' ');

/**
 * Page count, tracked by the stand-in the way jsPDF tracks it: one page to
 * begin with, one more each time the writer spills. The data export stamps
 * "Page i of n" on every page, which is only meaningful if n is real.
 */
let pageCount = 1;
const mockSetPage = vi.fn();
const mockGetNumberOfPages = vi.fn(() => pageCount);
// The footer lockup is drawn as vector paths (utils/pdfBrand.ts); one even-odd
// fill per lockup, so counting fills counts the pages that carry the mark.
const mockFillEvenOdd = vi.fn();
const pathOps = {
  moveTo: vi.fn(),
  lineTo: vi.fn(),
  curveTo: vi.fn(),
  close: vi.fn(),
  fillEvenOdd: mockFillEvenOdd
};

const mockJsPDF = vi.fn(() => ({
  output: () => new Blob(),
  addPage: mockAddPage,
  text: mockText,
  setFontSize: mockSetFontSize,
  setTextColor: mockSetTextColor,
  setFillColor: mockSetFillColor,
  rect: mockRect,
  addImage: mockAddImage,
  splitTextToSize: mockSplitTextToSize,
  getNumberOfPages: mockGetNumberOfPages,
  setPage: mockSetPage,
  getCurrentPageInfo: () => ({ pageNumber: pageCount }),
  ...pathOps,
  internal: {
    pageSize: {
      getWidth: () => 210, // A4 width in mm
      getHeight: () => 297 // A4 height in mm
    }
  }
}));

mockAddPage.mockImplementation(() => {
  pageCount += 1;
});

// Mock html2canvas
const mockToDataURL = vi.fn(() => 'data:image/png;base64,mockImageData');
const mockHtml2canvas = vi.fn(() => Promise.resolve({
  toDataURL: mockToDataURL,
  width: 800,
  height: 400
}));

// Mock dynamic imports
vi.mock('jspdf', async () => {
  return {
    default: mockJsPDF
  };
});

vi.mock('html2canvas', async () => {
  return {
    default: mockHtml2canvas
  };
});

describe('pdfExport', () => {
  const mockAccounts: Account[] = [
    { id: '1', name: 'Checking', type: 'checking', balance: 1000, currency: 'GBP' },
    { id: '2', name: 'Savings', type: 'savings', balance: 5000, currency: 'GBP' }
  ];

  // Transactions store SIGNED amounts: expenses are negative, income positive
  const mockTransactions: Transaction[] = [
    {
      id: '1',
      date: '2024-01-15',
      amount: -100,
      description: 'Grocery Shopping at Local Market',
      type: 'expense',
      category: 'Food',
      accountId: '1'
    },
    {
      id: '2',
      date: '2024-01-16',
      amount: 2000,
      description: 'Salary Payment',
      type: 'income',
      category: 'Income',
      accountId: '1'
    },
    {
      id: '3',
      date: '2024-01-17',
      amount: -50,
      description: 'Coffee Shop',
      type: 'expense',
      category: 'Dining',
      accountId: '1'
    }
  ];

  const mockReportData = {
    title: 'Financial Report',
    dateRange: 'January 2024',
    summary: {
      income: 2000,
      expenses: 1500,
      netIncome: 500,
      savingsRate: 25
    },
    categoryBreakdown: [
      { category: 'Food', amount: 800, percentage: 53.3 },
      { category: 'Transport', amount: 400, percentage: 26.7 },
      { category: 'Dining', amount: 300, percentage: 20.0 }
    ],
    topTransactions: mockTransactions
  };

  beforeEach(() => {
    vi.clearAllMocks();
    pageCount = 1;
    // Ensure timers are reset before using them
    vi.useRealTimers();
    // Mock date for consistent output
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2024-01-20T10:30:00'));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  describe('generatePDFReport', () => {
    it('brands every page of the report in its footer, and leaves the cursor on the last page', async () => {
      pageCount = 3;

      await generatePDFReport(mockReportData, mockAccounts);

      expect(mockFillEvenOdd).toHaveBeenCalledTimes(mockGetNumberOfPages());
      // The "Generated on" stamp writes after the branding pass, so the pass
      // must hand back the page it found rather than strand the stamp on page 1.
      expect(mockSetPage).toHaveBeenLastCalledWith(mockGetNumberOfPages());
    });

    it('generates PDF with all sections', async () => {
      await generatePDFReport(mockReportData, mockAccounts);

      // Check that jsPDF was instantiated
      expect(mockJsPDF).toHaveBeenCalled();

      // Verify title
      expect(mockSetFontSize).toHaveBeenCalledWith(24);
      expect(mockText).toHaveBeenCalledWith('Financial Report', 105, 20, { align: 'center' });

      // Verify date range
      expect(mockSetFontSize).toHaveBeenCalledWith(12);
      expect(mockText).toHaveBeenCalledWith('January 2024', 105, 30, { align: 'center' });

      // Verify summary section
      expect(mockText).toHaveBeenCalledWith('Financial Summary', 20, expect.any(Number));

      // Verify summary boxes
      expect(mockRect).toHaveBeenCalled();
      expect(mockText).toHaveBeenCalledWith('Income', expect.any(Number), expect.any(Number));
      expect(mockText).toHaveBeenCalledWith('£2,000.00', expect.any(Number), expect.any(Number));
      expect(mockText).toHaveBeenCalledWith('Expenses', expect.any(Number), expect.any(Number));
      expect(mockText).toHaveBeenCalledWith('£1,500.00', expect.any(Number), expect.any(Number));
      expect(mockText).toHaveBeenCalledWith('Net Income', expect.any(Number), expect.any(Number));
      expect(mockText).toHaveBeenCalledWith('£500.00', expect.any(Number), expect.any(Number));
      expect(mockText).toHaveBeenCalledWith('Savings Rate', expect.any(Number), expect.any(Number));
      expect(mockText).toHaveBeenCalledWith('25.0%', expect.any(Number), expect.any(Number));

      // Verify category table
      expect(mockText).toHaveBeenCalledWith('Expense Categories', expect.any(Number), expect.any(Number));
      expect(mockText).toHaveBeenCalledWith('Food', expect.any(Number), expect.any(Number));
      expect(mockText).toHaveBeenCalledWith('£800.00', expect.any(Number), expect.any(Number));
      expect(mockText).toHaveBeenCalledWith('53.3%', expect.any(Number), expect.any(Number));

      // Verify transactions table
      expect(mockText).toHaveBeenCalledWith('Top Transactions', expect.any(Number), expect.any(Number));
      expect(mockText).toHaveBeenCalledWith('15/01/2024', expect.any(Number), expect.any(Number));
      // Transaction description is truncated to 30 characters
      expect(mockText).toHaveBeenCalledWith('Grocery Shopping at Local Mark...', expect.any(Number), expect.any(Number));

      // Verify footer. The seconds went with the 4 Sep 2026 shape ruling: the
      // app has ONE date-time shape and a report is not produced to the second,
      // so the stamp is the house short date and the house clock.
      expect(mockText).toHaveBeenCalledWith(
        'Generated on 20/01/2024 at 10:30',
        105,
        287,
        { align: 'center' }
      );

      // Verify save
      expect(mockSave).toHaveBeenCalledWith(expect.anything(), 'financial-report-2024-01-20.pdf');
    });

    it('handles charts when provided', async () => {
      const mockChartElement = document.createElement('div');
      const reportWithCharts = {
        ...mockReportData,
        chartElements: [mockChartElement]
      };

      await generatePDFReport(reportWithCharts, mockAccounts);

      expect(mockHtml2canvas).toHaveBeenCalledWith(mockChartElement, {
        scale: 2,
        backgroundColor: '#ffffff',
        logging: false
      });

      expect(mockAddImage).toHaveBeenCalledWith(
        'data:image/png;base64,mockImageData',
        'PNG',
        20,
        expect.any(Number),
        170,
        85
      );
    });

    it('handles multiple charts', async () => {
      const mockChartElements = [
        document.createElement('div'),
        document.createElement('canvas'),
        document.createElement('svg')
      ];

      const reportWithCharts = {
        ...mockReportData,
        chartElements: mockChartElements
      };

      await generatePDFReport(reportWithCharts, mockAccounts);

      expect(mockHtml2canvas).toHaveBeenCalledTimes(3);
      expect(mockAddImage).toHaveBeenCalledTimes(3);
    });

    it('handles chart capture errors gracefully', async () => {
      mockHtml2canvas.mockRejectedValueOnce(new Error('Canvas error'));

      const reportWithCharts = {
        ...mockReportData,
        chartElements: [document.createElement('div')]
      };

      await generatePDFReport(reportWithCharts, mockAccounts);

      // PDF generation should continue despite chart capture error
      expect(mockSave).toHaveBeenCalled();
    });

    it('formats currency correctly', async () => {
      await generatePDFReport(mockReportData, mockAccounts);

      // Check GBP formatting
      expect(mockText).toHaveBeenCalledWith('£2,000.00', expect.any(Number), expect.any(Number));
      expect(mockText).toHaveBeenCalledWith('£1,500.00', expect.any(Number), expect.any(Number));
      expect(mockText).toHaveBeenCalledWith('£500.00', expect.any(Number), expect.any(Number));
    });

    it('handles negative net income', async () => {
      const negativeIncomeData = {
        ...mockReportData,
        summary: {
          income: 1000,
          expenses: 1500,
          netIncome: -500,
          savingsRate: -50
        }
      };

      await generatePDFReport(negativeIncomeData, mockAccounts);

      // Should use red color for negative net income
      expect(mockSetFillColor).toHaveBeenCalledWith(254, 242, 242); // Light red background
      expect(mockSetTextColor).toHaveBeenCalledWith(239, 68, 68); // Red text
      expect(mockText).toHaveBeenCalledWith('(£500.00)', expect.any(Number), expect.any(Number));
    });

    it('handles page breaks for long content', async () => {
      const manyCategories = Array(30).fill(null).map((_, i) => ({
        category: `Category ${i}`,
        amount: 100 * (i + 1),
        percentage: 3.33
      }));

      const longReportData = {
        ...mockReportData,
        categoryBreakdown: manyCategories
      };

      await generatePDFReport(longReportData, mockAccounts);

      // Should add pages for long content
      expect(mockAddPage).toHaveBeenCalled();
    });

    it('truncates long transaction descriptions', async () => {
      const longDescTransaction: Transaction = {
        id: '4',
        date: '2024-01-18',
        amount: -75,
        description: 'This is a very long transaction description that should be truncated in the PDF report',
        type: 'expense',
        category: 'Misc',
        accountId: '1'
      };

      const reportWithLongDesc = {
        ...mockReportData,
        topTransactions: [longDescTransaction]
      };

      await generatePDFReport(reportWithLongDesc, mockAccounts);

      expect(mockText).toHaveBeenCalledWith(
        'This is a very long transactio...',
        expect.any(Number),
        expect.any(Number)
      );
    });

    /**
     * The summary prints one Expenses figure and the table below it prints
     * another: netting drops a category whose refunds exceeded its spending
     * (it cannot be shown as negative spend), so the rows can add up to more
     * than the period's total. The screen warns about exactly this; the
     * printed report must never be less honest than the screen.
     */
    describe('when the category table does not add up to the Expenses figure', () => {
      const divergentData = {
        ...mockReportData,
        summary: { income: 500, expenses: 70, netIncome: 430, savingsRate: 86 },
        // £100 listed against a £70 period total: a refunded category netted
        // below zero and was dropped.
        categoryBreakdown: [{ category: 'Food', amount: 100, percentage: 100 }],
      };

      it('says which figure is the period total and what the rows add up to', async () => {
        await generatePDFReport(divergentData, mockAccounts);

        const printed = printedText();
        expect(printed).toContain('Total spending for the period is £70.00');
        expect(printed).toContain('The categories listed add up to £100.00');
        // The consequence, named: what the percentages are a share of, and why
        // the two figures differ.
        expect(printed).toContain('the percentages are shares of that');
        expect(printed).toMatch(/refunds cancelled its spending/);
      });

      it('prints nothing at all when the two figures agree', async () => {
        // 800 + 400 + 300 = 1,500 — exactly the summary's Expenses figure.
        await generatePDFReport(mockReportData, mockAccounts);

        const printed = printedText();
        expect(printed).not.toContain('Total spending for the period is');
        expect(printed).not.toMatch(/refunds/i);
      });
    });

    it('handles empty category breakdown', async () => {
      const noCategoriesData = {
        ...mockReportData,
        categoryBreakdown: []
      };

      await generatePDFReport(noCategoriesData, mockAccounts);

      expect(mockText).toHaveBeenCalledWith('Expense Categories', expect.any(Number), expect.any(Number));
      // Table header should still be rendered
      expect(mockText).toHaveBeenCalledWith('Category', expect.any(Number), expect.any(Number));
    });

    it('handles empty transactions', async () => {
      const noTransactionsData = {
        ...mockReportData,
        topTransactions: []
      };

      await generatePDFReport(noTransactionsData, mockAccounts);

      expect(mockText).toHaveBeenCalledWith('Top Transactions', expect.any(Number), expect.any(Number));
      // Table header should still be rendered
      expect(mockText).toHaveBeenCalledWith('Date', expect.any(Number), expect.any(Number));
    });

    it('limits transactions to top 10', async () => {
      const manyTransactions = Array(20).fill(null).map((_, i) => ({
        id: `trans-${i}`,
        date: '2024-01-01',
        amount: -100,
        description: `Transaction ${i}`,
        type: 'expense' as const,
        category: 'Test',
        accountId: '1'
      }));

      const reportWithManyTrans = {
        ...mockReportData,
        topTransactions: manyTransactions
      };

      await generatePDFReport(reportWithManyTrans, mockAccounts);

      // Count how many transaction descriptions were rendered
      const transactionCalls = mockText.mock.calls.filter(
        (call) => typeof call[0] === 'string' && call[0].startsWith('Transaction ')
      );
      expect(transactionCalls).toHaveLength(10);
    });

    it('applies alternating row colors', async () => {
      await generatePDFReport(mockReportData, mockAccounts);

      // Should set fill color for alternating rows
      expect(mockSetFillColor).toHaveBeenCalledWith(249, 250, 251);
    });

    it('handles income vs expense coloring', async () => {
      await generatePDFReport(mockReportData, mockAccounts);

      // Income should be green
      expect(mockSetTextColor).toHaveBeenCalledWith(34, 197, 94);
      expect(mockText).toHaveBeenCalledWith('+£2,000.00', expect.any(Number), expect.any(Number));

      // Expense should be red
      expect(mockSetTextColor).toHaveBeenCalledWith(239, 68, 68);
      // The +/- PAIR, which Design's ruling explicitly leaves alone: these are
      // direction markers on positive magnitudes, not negative numbers.
      expect(mockText).toHaveBeenCalledWith('-£100.00', expect.any(Number), expect.any(Number));
    });

    it('dynamically loads jsPDF only once', async () => {
      // Clear the module cache
      vi.resetModules();

      // First call
      await generatePDFReport(mockReportData, mockAccounts);
      
      // Second call
      await generatePDFReport(mockReportData, mockAccounts);

      // jsPDF constructor should be called twice (once per report)
      expect(mockJsPDF).toHaveBeenCalledTimes(2);
    });

    it('dynamically loads html2canvas only once when needed', async () => {
      // Clear the module cache
      vi.resetModules();

      const reportWithCharts = {
        ...mockReportData,
        chartElements: [document.createElement('div')]
      };

      // First call with charts
      await generatePDFReport(reportWithCharts, mockAccounts);
      
      // Second call with charts
      await generatePDFReport(reportWithCharts, mockAccounts);

      // html2canvas should be called twice (once per chart)
      expect(mockHtml2canvas).toHaveBeenCalledTimes(2);
    });
  });

  describe('generateSimplePDFReport', () => {
    it('generates PDF without charts', async () => {
      const reportWithCharts = {
        ...mockReportData,
        chartElements: [document.createElement('div')]
      };

      await generateSimplePDFReport(reportWithCharts, mockAccounts);

      // Should not call html2canvas
      expect(mockHtml2canvas).not.toHaveBeenCalled();
      
      // Should still generate the PDF
      expect(mockSave).toHaveBeenCalled();
    });

    it('passes through all other data unchanged', async () => {
      await generateSimplePDFReport(mockReportData, mockAccounts);

      // All text content should still be rendered
      expect(mockText).toHaveBeenCalledWith('Financial Report', expect.any(Number), expect.any(Number), expect.any(Object));
      expect(mockText).toHaveBeenCalledWith('Financial Summary', expect.any(Number), expect.any(Number));
      expect(mockText).toHaveBeenCalledWith('Expense Categories', expect.any(Number), expect.any(Number));
      expect(mockText).toHaveBeenCalledWith('Top Transactions', expect.any(Number), expect.any(Number));
    });
  });

  /**
   * The Export Data page's listing. What it replaced had no page breaks at
   * all, printed "Charts would be rendered here from DOM elements" into the
   * file, and formatted every figure as US dollars.
   */
  describe('generateDataExportPDF', () => {
    const makeRow = (index: number, overrides: Partial<DataExportTransaction> = {}): DataExportTransaction => ({
      id: `tx-${index}`,
      date: new Date('2025-03-04'),
      amount: -10 - index,
      description: `Payment ${index}`,
      type: 'expense',
      category: 'cat-uuid-not-for-printing',
      categoryLabel: 'Food : Groceries',
      accountLabel: 'Everyday Account',
      accountCurrency: 'GBP',
      accountId: 'acc-1',
      ...overrides
    });

    const baseData = {
      title: 'Reckley export',
      dateRange: 'This month: 01/03/2025 to 31/03/2025',
      currency: 'GBP',
      filename: 'reckley-export-2025-03-31.pdf'
    };

    it('prints the category NAME and never the stored id', async () => {
      await generateDataExportPDF({ ...baseData, transactions: [makeRow(1)] });

      expect(mockText).toHaveBeenCalledWith('Food : Groceries', expect.any(Number), expect.any(Number));
      expect(printedText()).not.toContain('cat-uuid-not-for-printing');
    });

    it('formats money in the currency it was given, not a hard-coded one', async () => {
      await generateDataExportPDF({
        ...baseData,
        currency: 'GBP',
        transactions: [makeRow(1, { amount: -1234.5 })]
      });

      expect(printedText()).toContain('(£1,234.50)');
      expect(printedText()).not.toContain('$');
    });

    /**
     * The bug this whole function exists to fix: content past the first page
     * used to be written off the bottom of it and silently lost.
     */
    it('starts new pages for a listing that will not fit on one', async () => {
      const rows = Array.from({ length: 120 }, (_, index) => makeRow(index));

      await generateDataExportPDF({ ...baseData, transactions: rows });

      expect(mockAddPage).toHaveBeenCalled();
      // Every row is printed, not just the ones that fit on page one.
      const printedRows = mockText.mock.calls.filter(
        call => typeof call[0] === 'string' && call[0].startsWith('Payment ')
      );
      expect(printedRows).toHaveLength(120);
    });

    it('repeats the column headers on each new page', async () => {
      const rows = Array.from({ length: 120 }, (_, index) => makeRow(index));

      await generateDataExportPDF({ ...baseData, transactions: rows });

      const headerDraws = mockText.mock.calls.filter(call => call[0] === 'Description');
      expect(headerDraws.length).toBeGreaterThan(1);
    });

    it('numbers every page, so a short file cannot be mistaken for a truncated one', async () => {
      const rows = Array.from({ length: 120 }, (_, index) => makeRow(index));

      await generateDataExportPDF({ ...baseData, transactions: rows });

      const pages = mockGetNumberOfPages();
      expect(pages).toBeGreaterThan(1);
      expect(mockSetPage).toHaveBeenCalledTimes(pages);
      expect(printedText()).toContain(`Page 1 of ${pages}`);
    });

    it('puts the lockup in the footer of every page, once each, drawn in the navy', async () => {
      const rows = Array.from({ length: 120 }, (_, index) => makeRow(index));

      await generateDataExportPDF({ ...baseData, transactions: rows });

      const pages = mockGetNumberOfPages();
      expect(pages).toBeGreaterThan(1);
      expect(mockFillEvenOdd).toHaveBeenCalledTimes(pages);
      expect(mockSetFillColor).toHaveBeenCalledWith(26, 35, 50);
    });

    it('totals the accounts section in Decimal', async () => {
      const accounts: Account[] = [
        { id: 'a', name: 'Current', type: 'current', balance: 0.1, currency: 'GBP', lastUpdated: new Date('2025-03-01') },
        { id: 'b', name: 'Savings', type: 'savings', balance: 0.2, currency: 'GBP', lastUpdated: new Date('2025-03-01') }
      ];

      await generateDataExportPDF({ ...baseData, accounts });

      // 0.1 + 0.2 is 0.30000000000000004 in float, and £0.30 in money.
      expect(printedText()).toContain('Total of 2 accounts: £0.30');
    });

    it('prints a dollar as a dollar, and totals it converted', async () => {
      const accounts: Account[] = [
        { id: 'a', name: 'Current', type: 'current', balance: 100, currency: 'GBP', lastUpdated: new Date('2025-03-01') },
        { id: 'b', name: 'Dollars', type: 'current', balance: 200, currency: 'USD', lastUpdated: new Date('2025-03-01') }
      ];
      const half = toDecimal(0.5);
      await generateDataExportPDF({
        ...baseData,
        accounts,
        transactions: [makeRow(1, { amount: -10 }), makeRow(2, { amount: -40, accountId: 'b', accountCurrency: 'USD' })],
        convert: row => (row.accountId === 'b' ? half : null),
        rateToday: currency => (currency === 'USD' ? half : null)
      });

      expect(printedText()).toContain('$200.00');
      expect(printedText()).toContain('-$40.00');
      expect(printedText()).toContain('Total of 2 accounts: £200.00');
      expect(printedText()).toContain('2 transactions, netting (£30.00)');
    });

    it('gives each currency its own total when there is no rate', async () => {
      await generateDataExportPDF({
        ...baseData,
        transactions: [makeRow(1, { amount: 10 }), makeRow(2, { amount: 40, accountCurrency: 'USD' })]
      });

      expect(printedText()).toContain('2 transactions, netting £10.00 and $40.00');
    });

    it('omits a section the user did not ask for', async () => {
      await generateDataExportPDF({ ...baseData, transactions: [makeRow(1)] });

      expect(printedText()).toContain('Transactions');
      expect(printedText()).not.toContain('Accounts');
    });

    it('saves under the filename it was given', async () => {
      await generateDataExportPDF({ ...baseData, transactions: [makeRow(1)] });

      expect(mockSave).toHaveBeenCalledWith(expect.anything(), 'reckley-export-2025-03-31.pdf');
    });
  });
});