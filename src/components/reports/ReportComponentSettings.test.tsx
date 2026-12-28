import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import ReportComponentSettings from './ReportComponentSettings';
import type { ConfigValue, ReportComponentConfig, ReportComponentType } from '../../types';

const show = (type: ReportComponentType, config: ReportComponentConfig) => {
  const onChange = vi.fn<(settings: Record<string, ConfigValue>) => void>();
  render(<ReportComponentSettings component={{ id: 'c', type, title: 'Block', config, width: 'full' }} onChange={onChange} />);
  return onChange;
};

describe('ReportComponentSettings', () => {
  it('ticks and unticks a figure', () => {
    const onChange = show('summary-stats', { metrics: ['income', 'savingsRate'] });
    expect(screen.getByLabelText('Income')).toBeChecked();
    fireEvent.click(screen.getByLabelText('Spending'));
    expect(onChange).toHaveBeenLastCalledWith({ metrics: ['income', 'expenses', 'savingsRate'] });
    fireEvent.click(screen.getByLabelText('Income'));
    expect(onChange).toHaveBeenLastCalledWith({ metrics: ['savingsRate'] });
  });

  it('asks for an order in words and stores both halves of it', () => {
    const onChange = show('table', { sortBy: 'amount', sortOrder: 'desc', limit: 20 });
    const order = screen.getByLabelText('Order');
    expect(order).toHaveDisplayValue('Largest first');
    fireEvent.change(order, { target: { value: '3' } });
    expect(onChange).toHaveBeenCalledWith({ sortBy: 'date', sortOrder: 'asc' });
  });

  it('can be emptied on the way to another number, and stores only a real one', () => {
    const onChange = show('table', { limit: 20 });
    const rows = screen.getByLabelText('How many to list');
    for (const value of ['', '0', '2.5']) fireEvent.change(rows, { target: { value } });
    expect(onChange).not.toHaveBeenCalled();
    fireEvent.change(rows, { target: { value: '35' } });
    expect(onChange).toHaveBeenCalledWith({ limit: 35 });
  });

  it('offers no box for a stored setting that does nothing', () => {
    show('line-chart', { dataType: 'income-vs-expenses', showLegend: true, showDataLabels: false });
    expect(screen.getByRole('combobox')).toHaveDisplayValue('Income and spending');
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
  });
});
