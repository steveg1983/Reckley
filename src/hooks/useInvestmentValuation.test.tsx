import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { InvestmentEvent } from '../services/investments/events';

const port = vi.hoisted(() => ({
  listAllInvestmentEvents: vi.fn(),
  listAllInvestmentPrices: vi.fn(),
  listInvestments: vi.fn()
}));
vi.mock('@data', () => ({ dataPort: port }));

const { useInvestmentValuation, bumpInvestmentValuation } = await import('./useInvestmentValuation');
const { default: LedgerNotice } = await import('../components/LedgerNotice');

// Every figure invented.
const bought: InvestmentEvent = {
  id: 'e', accountId: 'a', symbol: 'ABC', securityName: 'ABC', date: '2020-01-10', kind: 'buy',
  quantity: '10', price: '10', fees: null, amount: '100', currency: 'GBP', source: 'manual', splitFrom: null
};

function Worth(): React.JSX.Element {
  return <p>gain {useInvestmentValuation().deltaAt('a', '2020-03-01').toString()}</p>;
}
const Page = ({ valued = true }: { valued?: boolean }): React.JSX.Element => <><LedgerNotice />{valued && <Worth />}</>;

describe('investments that could not be read', () => {
  beforeEach(() => {
    port.listAllInvestmentEvents.mockReset().mockResolvedValue([bought]);
    port.listAllInvestmentPrices.mockReset().mockResolvedValue([{ symbol: 'ABC', date: '2020-02-01', price: '15', currency: 'GBP' }]);
    port.listInvestments.mockReset().mockResolvedValue([]);
  });

  it('says what they are worth may be wrong, and Try again puts it right', async () => {
    port.listAllInvestmentPrices.mockRejectedValueOnce(new Error('offline'));
    render(<Page />);
    expect(await screen.findByRole('status')).toHaveTextContent(/what your investments are worth may be wrong/);
    expect(screen.getByText('gain 0')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('gain 50')).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole('status')).not.toBeInTheDocument());
  });

  it('keeps the last valuation when a later read fails', async () => {
    render(<Page />);
    await screen.findByText('gain 50');
    expect(screen.queryByRole('status')).not.toBeInTheDocument();

    port.listInvestments.mockRejectedValueOnce(new Error('offline'));
    bumpInvestmentValuation();
    expect(await screen.findByRole('status')).toBeInTheDocument();
    expect(screen.getByText('gain 50')).toBeInTheDocument();
  });

  it('says nothing on a page that shows no investment figures', async () => {
    port.listInvestments.mockRejectedValueOnce(new Error('offline'));
    const { rerender } = render(<Page />);
    await screen.findByRole('status');
    rerender(<Page valued={false} />);
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });
});
