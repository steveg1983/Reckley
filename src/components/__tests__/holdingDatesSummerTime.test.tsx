import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { PreferencesProvider } from '../../contexts/PreferencesContext';
import PortfolioManager, { type HoldingFormValues, type PurchaseDetails } from '../PortfolioManager';
import { ledgerDate, ledgerDayOf } from '../../utils/dayKey';

/**
 * A HOLDING BOUGHT IN SUMMER WAS STORED A DAY EARLY.
 *
 * Found by using the form (26 Dec 2026): one day typed, and both
 * sides of the cash leg under the day before. The form built LOCAL midnight, which in
 * British Summer Time is 23:00 the day before in UTC, and the UTC day is what
 * the database keeps. Run in London on purpose: in UTC, as on CI, the fault
 * cannot be seen. The suite's clock stands in January 2025, so the form is given
 * a day before that. Symbols and figures invented.
 */

vi.mock('../StockSymbolSearch', () => ({
  default: ({ onManual }: { onManual?: (typed: string) => void }) => (
    <button type="button" onClick={() => onManual?.('Rivermouth Index Acc')}>add by hand</button>
  ),
}));

vi.mock('../../services/stockPriceService', () => ({
  fetchQuotes: vi.fn(async () => ({ quotes: new Map<string, never>(), errors: new Map<string, never>() })),
}));

const zoneBefore = process.env.TZ;

describe.each(['Europe/London', 'America/New_York'])('a day picked in %s', (zone) => {
  beforeAll(() => {
    process.env.TZ = zone;
  });
  afterAll(() => {
    if (zoneBefore === undefined) delete process.env.TZ;
    else process.env.TZ = zoneBefore;
  });

  it('runs in a zone whose summer clock is not UTC', () => {
    expect(new Date('2026-07-15T00:00:00').toISOString()).not.toBe('2026-07-15T00:00:00.000Z');
  });

  it.each(['2026-07-15', '2026-12-24'])('goes to the ledger and back as %s', (day) => {
    expect(ledgerDate(day).toISOString().slice(0, 10)).toBe(day);
    expect(ledgerDayOf(ledgerDate(day))).toBe(day);
    expect(ledgerDayOf(day)).toBe(day);
  });

  it('leaves the add form as the day that was typed', async () => {
    const onAdd = vi.fn<(values: HoldingFormValues, purchase: PurchaseDetails) => Promise<void>>(async () => {});
    render(
      <PreferencesProvider>
        <PortfolioManager
          holdings={[]}
          currency="GBP"
          fundingAccounts={[]}
          onAdd={onAdd}
          onEdit={vi.fn(async () => {})}
          onDelete={vi.fn(async () => {})}
        />
      </PreferencesProvider>
    );
    fireEvent.click(screen.getByRole('button', { name: /add your first holding/i }));
    fireEvent.click(screen.getByRole('button', { name: 'add by hand' }));
    fireEvent.change(screen.getByLabelText('Units held'), { target: { value: '10' } });
    fireEvent.change(screen.getByLabelText('Average cost per unit'), { target: { value: '2.50' } });
    fireEvent.change(screen.getByLabelText('Purchase date'), { target: { value: '15/07/2024' } });
    fireEvent.blur(screen.getByLabelText('Purchase date'));
    fireEvent.click(screen.getByRole('button', { name: 'Add holding' }));
    await waitFor(() => expect(onAdd).toHaveBeenCalledTimes(1));
    expect(onAdd.mock.calls[0]?.[1].date.toISOString()).toBe('2024-07-15T00:00:00.000Z');
  });
});
