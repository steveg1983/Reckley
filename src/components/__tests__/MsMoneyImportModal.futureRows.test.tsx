import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import type { MnyExport } from '../../services/import/msMoney/transform';
import { FUTURE_ROWS_LEFT_OUT } from '../../utils/futureDate';

/**
 * The Microsoft Money migration tells the person, before they confirm, which
 * rows it leaves out for being dated after today (owner, 1-2 Dec 2026), apart
 * from everything else it reports, and again when it is done.
 *
 * The file READER is replaced, because no real .mny may be in this repo; the
 * transform behind it is the real one. Every name and figure is invented.
 */

const SYNTHETIC: MnyExport = {
  accounts: [{
    id: 1, name: 'Synthetic Current', moneyType: 'bank', relatedAccountId: null, currencyCode: 'GBP',
    openingBalance: '100.00', reconstructedBalance: '-160.00', closed: false, openDate: null, closeDate: null, comment: null,
  }],
  categories: [],
  payees: [{ id: 50, name: 'Synthetic Landlord', parentId: null, hidden: false }],
  transactions: [
    { id: 1, accountId: 1, date: '2020-01-10', amount: '-10.00', categoryId: null, payeeId: null, memo: 'Coffee', ref: null, clearedStatus: 0, linkAccountId: null, role: 'standalone' },
    // The test setup's clock stands in January 2025, so 2099 is after today.
    { id: 2, accountId: 1, date: '2099-03-01', amount: '-250.00', categoryId: null, payeeId: 50, memo: null, ref: null, clearedStatus: 0, linkAccountId: null, role: 'standalone' },
  ],
};

vi.mock('../../services/import/msMoney/mnyReader', () => ({
  readMnyExport: () => SYNTHETIC,
  MnyReadError: class MnyReadError extends Error {},
}));

const { default: MsMoneyImportModal } = await import('../MsMoneyImportModal');

describe('MsMoneyImportModal: rows dated after today', () => {
  it('lists them on their own before the import, and again when it is done', async () => {
    const onExecute = vi.fn(async () => {});
    render(
      <MsMoneyImportModal isOpen onClose={vi.fn()} onBackup={vi.fn()} onExecute={onExecute} onImported={vi.fn()} />
    );

    const input = document.querySelector('input[type=file]');
    if (!(input instanceof HTMLInputElement)) throw new Error('no file input');
    const file = new File([new Uint8Array([1, 2, 3])], 'ledger.mny');
    Object.defineProperty(file, 'arrayBuffer', { value: () => Promise.resolve(new ArrayBuffer(3)) });
    fireEvent.change(input, { target: { files: [file] } });

    const list = await screen.findByRole('region', { name: 'Left out: dated after today' });
    expect(within(list).getByText('1 transaction is dated after today')).toBeInTheDocument();
    expect(within(list).getByText(FUTURE_ROWS_LEFT_OUT)).toBeInTheDocument();
    expect(within(list).getByText(/01\/03\/2099 · Synthetic Current · Synthetic Landlord · -?\(?£250\.00\)?/)).toBeInTheDocument();
    // The count of what will be imported is the one row that has happened.
    expect(screen.getByText('Transactions').parentElement).toHaveTextContent(/^Transactions1/);

    fireEvent.click(screen.getByRole('button', { name: /Download a backup/ }));
    fireEvent.change(screen.getByPlaceholderText('DELETE'), { target: { value: 'DELETE' } });
    fireEvent.click(screen.getByRole('button', { name: /Delete everything/ }));

    await waitFor(() => expect(screen.getByText('Import complete')).toBeInTheDocument());
    const handed = onExecute.mock.calls[0] as unknown as [{ transactions: Array<{ id: string }>; accounts: Array<{ balance: number }> }];
    expect(handed[0].transactions.map(t => t.id)).toEqual(['mny-txn-1']);
    expect(handed[0].accounts[0].balance).toBe(90);
    expect(screen.getByRole('region', { name: 'Left out: dated after today' })).toBeInTheDocument();
  });
});
