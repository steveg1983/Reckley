import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { PreferencesProvider } from '../../contexts/PreferencesContext';
import PortfolioManager, { type HoldingFormValues, type PurchaseDetails } from '../PortfolioManager';

/**
 * Where shares cannot be looked up (the desktop edition), the form takes the
 * share as typed. Every name and figure invented.
 */
const fetchQuotes = vi.fn();
vi.mock('../../services/stockPriceService', () => ({
  fetchQuotes: (...args: unknown[]) => fetchQuotes(...args),
}));

const onAdd = vi.fn<(values: HoldingFormValues, purchase: PurchaseDetails) => Promise<void>>(
  async () => {}
);

const openForm = (): void => {
  render(
    <PreferencesProvider>
      <PortfolioManager
        holdings={[]}
        currency="GBP"
        fundingAccounts={[]}
        onAdd={onAdd}
        onEdit={vi.fn(async () => {})}
        onDelete={vi.fn(async () => {})}
        canLookUpShares={false}
      />
    </PreferencesProvider>
  );
  fireEvent.click(screen.getByRole('button', { name: /add your first holding/i }));
};

const type = (label: string | RegExp, value: string): void => {
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
};

const save = (): void => {
  const buttons = screen.getAllByRole('button', { name: /^(add|save)/i });
  const last = buttons[buttons.length - 1];
  if (!last) throw new Error('no save button');
  fireEvent.click(last);
};

describe('a share typed by hand, with nothing to look it up', () => {
  beforeEach(() => {
    onAdd.mockClear();
    fetchQuotes.mockClear();
  });

  it('saves the ticker in capitals and the name as typed, and asks nobody for a price', async () => {
    openForm();
    type('Ticker or short name', ' abc.l ');
    type('Full name (optional)', 'Alphabet Soup');
    type('Units held', '10');
    type('Average cost per unit', '2.50');
    save();
    await waitFor(() => expect(onAdd).toHaveBeenCalledTimes(1));
    expect(onAdd.mock.calls[0]?.[0]).toMatchObject({ symbol: 'ABC.L', name: 'Alphabet Soup', currency: 'GBP' });
    expect(fetchQuotes).not.toHaveBeenCalled();
  });

  it('uses the ticker when no name is given', async () => {
    openForm();
    type('Ticker or short name', 'abc.l');
    type('Units held', '10');
    type('Average cost per unit', '2.50');
    save();
    await waitFor(() => expect(onAdd).toHaveBeenCalledTimes(1));
    expect(onAdd.mock.calls[0]?.[0]).toMatchObject({ symbol: 'ABC.L', name: 'ABC.L' });
  });

  it('says what is missing when the ticker is blank', () => {
    openForm();
    type('Ticker or short name', '   ');
    save();
    expect(screen.getByText('Enter the ticker or a short name first')).toBeInTheDocument();
    expect(onAdd).not.toHaveBeenCalled();
  });
});
