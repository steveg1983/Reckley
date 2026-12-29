/** Two report kinds that drew nothing until 28 December 2026. Figures are invented. */
import { cleanup, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import CustomReportViewer from './CustomReportViewer';
import type { CategoryBreakdownRow, PeriodComparison } from '../services/customReportService';
import type { ReportComponentConfig, ReportComponentType } from '../types';

vi.mock('../hooks/useCurrencyDecimal', () => ({
  useCurrencyDecimal: () => ({ formatCurrency: (value: number) => `£${value.toFixed(2)}` })
}));

const show = (type: ReportComponentType, data: unknown, config: ReportComponentConfig = {}): void => {
  const startDate = new Date(2026, 6, 1);
  const endDate = new Date(2026, 6, 31);
  render(
    <CustomReportViewer
      onClose={() => undefined}
      generated={{
        report: {
          id: 'r', name: 'Synthetic', description: '', filters: { dateRange: 'month' },
          components: [{ id: 'c', type, title: 'Block', config, width: 'full' }],
          createdAt: startDate, updatedAt: startDate
        },
        dateRange: { startDate, endDate },
        data: { c: data },
        holdsForeign: false
      }}
    />
  );
};

describe('CustomReportViewer', () => {
  it('shows what was spent, the budget and what is over', () => {
    const rows: CategoryBreakdownRow[] = [
      { category: 'Food', actual: 125, budget: 100, left: -25 },
      { category: 'Home', actual: 7, budget: null, left: null }
    ];
    show('category-breakdown', rows);
    const food = within(screen.getByRole('row', { name: /Food/ }));
    expect(food.getByText('£125.00')).toBeInTheDocument();
    expect(food.getAllByText(/£100\.00/).length).toBeGreaterThan(0);
    expect(food.getByText(/£25\.00/)).toHaveTextContent('£25.00 over');
    expect(screen.getByRole('row', { name: /Home/ })).toHaveTextContent('Home£7.00');
  });

  it('sets the two periods side by side with the change', () => {
    const period = { startDate: new Date(2026, 6, 1), endDate: new Date(2026, 6, 20), transactionCount: 3 };
    const comparison: PeriodComparison = {
      current: { ...period, income: 300, expenses: 100, netIncome: 200 },
      previous: { ...period, income: 250, expenses: 90, netIncome: 160 }
    };
    show('date-comparison', comparison);
    const income = screen.getByRole('row', { name: /^Income £/ });
    expect(income).toHaveTextContent('£300.00');
    expect(income).toHaveTextContent('£250.00');
    expect(income).toHaveTextContent('+£50.00');
  });

  it('shows a savings rate as a percentage, never as money', () => {
    show('summary-stats', { savingsRate: 51.07 });
    expect(screen.getByText('51.1%')).toBeInTheDocument();
  });

  it('gives each category’s share only when asked', () => {
    const pie = { labels: ['Food', 'Home'], data: [75, 25] };
    show('pie-chart', pie, { showPercentages: true });
    expect(screen.getByText('75%')).toBeInTheDocument();
    cleanup();
    show('pie-chart', pie, { showPercentages: false });
    expect(screen.queryByText('75%')).not.toBeInTheDocument();
  });
});
