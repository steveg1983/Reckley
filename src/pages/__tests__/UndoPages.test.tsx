import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import Trash from '../Trash';
import PastImports from '../PastImports';
import type { Transaction } from '../../types';
import type { ImportRun, ImportRunRow, TrashEntry } from '../../types/undo';

const port = vi.hoisted(() => ({
  listClosedAccounts: vi.fn(),
  listTrash: vi.fn(),
  restoreFromTrash: vi.fn(),
  emptyTrash: vi.fn(),
  listImportRuns: vi.fn(),
  listImportRunRows: vi.fn(),
  undoImportRun: vi.fn(),
  getBankFedTransactionIds: vi.fn()
}));
const app = vi.hoisted(() => ({ refreshAccountsAndTransactions: vi.fn() }));
const toast = vi.hoisted(() => ({ showSuccess: vi.fn(), showError: vi.fn() }));

vi.mock('@data', () => ({ dataPort: port }));
vi.mock('../../contexts/AppContextSupabase', () => ({
  useApp: () => ({
    accounts: [{ id: 'acc', name: 'Current', currency: 'GBP' }],
    refreshAccountsAndTransactions: app.refreshAccountsAndTransactions
  })
}));
vi.mock('../../contexts/ToastContext', () => ({ useToast: () => toast }));

const row = (id: string, description: string, amount: number, extra: Partial<Transaction> = {}): Transaction => ({
  id,
  accountId: 'acc',
  amount,
  date: new Date('2026-11-20T12:00:00Z'),
  description,
  category: 'food',
  type: 'expense',
  ...extra
});

const entry = (id: string, description: string, extra: Partial<TrashEntry> = {}): TrashEntry => ({
  id,
  accountId: 'acc',
  deletedAt: new Date('2026-12-01T10:00:00Z'),
  transaction: row(id, description, -12.5),
  splitCount: 0,
  counterpartId: null,
  importRunId: null,
  ...extra
});

beforeEach(() => {
  vi.clearAllMocks();
  app.refreshAccountsAndTransactions.mockResolvedValue(undefined);
  port.listClosedAccounts.mockResolvedValue([{ id: 'old', name: 'Holiday savings', currency: 'EUR', isActive: false }]);
});

describe('the Trash page', () => {
  it('says what the Trash is, and that nothing in it is in a balance', async () => {
    port.listTrash.mockResolvedValue([]);
    render(<Trash />);

    expect(screen.getByText(/kept here for 30 days and can be put back/)).toBeInTheDocument();
    expect(screen.getByText(/Nothing here is counted in any balance/)).toBeInTheDocument();
    expect(await screen.findByText('The Trash is empty')).toBeInTheDocument();
  });

  it('lists an entry with when it leaves, and puts it back on one press', async () => {
    port.listTrash.mockResolvedValue([entry('t1', 'Boiler repair', { splitCount: 2, importRunId: 'run' })]);
    port.restoreFromTrash.mockResolvedValue(row('t1', 'Boiler repair', -12.5));
    render(<Trash />);

    expect(await screen.findByText('Boiler repair')).toBeInTheDocument();
    expect(screen.getByText(/kept until/)).toHaveTextContent('2 split lines');
    expect(screen.getByText(/kept until/)).toHaveTextContent('removed by undoing an import');

    await userEvent.click(screen.getByRole('button', { name: 'Put back Boiler repair' }));

    await waitFor(() => expect(screen.queryByText('Boiler repair')).not.toBeInTheDocument());
    expect(port.restoreFromTrash).toHaveBeenCalledWith('t1');
    // Every other screen is reading a ledger that has just changed.
    expect(app.refreshAccountsAndTransactions).toHaveBeenCalled();
    expect(toast.showSuccess).toHaveBeenCalledWith('Put back in Current');
  });

  it('shows the engine’s own sentence when a row cannot be put back, and keeps the entry', async () => {
    port.listTrash.mockResolvedValue([entry('t1', 'Boiler repair')]);
    port.restoreFromTrash.mockRejectedValue(new Error('This transaction has come in again since it was deleted.'));
    render(<Trash />);

    await userEvent.click(await screen.findByRole('button', { name: 'Put back Boiler repair' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('has come in again since it was deleted');
    expect(screen.getByText('Boiler repair')).toBeInTheDocument();
    expect(app.refreshAccountsAndTransactions).not.toHaveBeenCalled();
  });

  it('asks before removing one for good', async () => {
    port.listTrash.mockResolvedValue([entry('t1', 'Boiler repair'), entry('t2', 'Window cleaner')]);
    port.emptyTrash.mockResolvedValue(1);
    render(<Trash />);

    await userEvent.click(await screen.findByRole('button', { name: 'Remove Boiler repair for good' }));
    expect(port.emptyTrash).not.toHaveBeenCalled();

    const question = screen.getByRole('group', { name: 'Remove Boiler repair for good?' });
    await userEvent.click(within(question).getByRole('button', { name: 'Yes, remove' }));

    await waitFor(() => expect(screen.queryByText('Boiler repair')).not.toBeInTheDocument());
    expect(port.emptyTrash).toHaveBeenCalledWith(['t1']);
    expect(screen.getByText('Window cleaner')).toBeInTheDocument();
  });

  it('names a closed account, and prints its payment in that account’s currency', async () => {
    port.listTrash.mockResolvedValue([entry('t1', 'Ferry', { accountId: 'old' })]);
    render(<Trash />);

    expect(await screen.findByText(/Holiday savings \(closed\)/)).toBeInTheDocument();
    expect(screen.getByText(/€12\.50/)).toBeInTheDocument();
  });

  it('does not ask for closed accounts when nothing here is from one', async () => {
    port.listTrash.mockResolvedValue([entry('t1', 'Boiler repair')]);
    render(<Trash />);

    expect(await screen.findByText('Boiler repair')).toBeInTheDocument();
    expect(port.listClosedAccounts).not.toHaveBeenCalled();
  });

  it('asks before emptying all of it', async () => {
    port.listTrash.mockResolvedValue([entry('t1', 'Boiler repair'), entry('t2', 'Window cleaner')]);
    port.emptyTrash.mockResolvedValue(2);
    render(<Trash />);

    await userEvent.click(await screen.findByRole('button', { name: 'Empty the Trash' }));
    expect(port.emptyTrash).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Yes, empty it' }));

    expect(await screen.findByText('The Trash is empty')).toBeInTheDocument();
    expect(port.emptyTrash).toHaveBeenCalledWith(undefined);
  });
});

describe('the Past imports page', () => {
  const run: ImportRun = {
    id: 'run',
    accountId: 'acc',
    kind: 'csv',
    fileName: 'november.csv',
    createdAt: new Date('2026-12-02T09:00:00Z'),
    undoneAt: null,
    rowsInLedger: 3,
    rowsInTrash: 0
  };
  const arrived = (id: string, description: string): Transaction => row(id, description, -5);
  const rows: ImportRunRow[] = [
    { transaction: arrived('a', 'Untouched one'), asImported: arrived('a', 'Untouched one') },
    { transaction: { ...arrived('b', 'Re-filed one'), category: 'home' }, asImported: arrived('b', 'Re-filed one') },
    { transaction: arrived('c', 'Fed one'), asImported: arrived('c', 'Fed one') }
  ];

  const page = () =>
    render(
      <MemoryRouter>
        <PastImports />
      </MemoryRouter>
    );

  it('says why the list is empty instead of looking as though nothing was ever imported', async () => {
    port.listImportRuns.mockResolvedValue([]);
    page();

    expect(await screen.findByText('No imports are listed yet')).toBeInTheDocument();
    expect(screen.getByText(/A file imported before then was not recorded as one thing/)).toBeInTheDocument();
  });

  it('ticks the untouched rows, leaves the changed ones unticked and says what changed', async () => {
    port.listImportRuns.mockResolvedValue([run]);
    port.listImportRunRows.mockResolvedValue(rows);
    port.getBankFedTransactionIds.mockResolvedValue(['c']);
    page();

    await userEvent.click(await screen.findByRole('button', { name: 'Undo this import…' }));

    expect(await screen.findByRole('checkbox', { name: /Untouched one/ })).toBeChecked();
    expect(screen.getByRole('checkbox', { name: /Re-filed one/ })).not.toBeChecked();
    expect(screen.getByRole('checkbox', { name: /Fed one/ })).not.toBeChecked();
    expect(screen.getByText('re-filed')).toBeInTheDocument();
    expect(screen.getByText('now the bank feed’s own row')).toBeInTheDocument();
    expect(screen.getByText(/1 transaction will move to the Trash/)).toBeInTheDocument();
  });

  it('removes exactly the rows ticked, then re-reads the ledger and the list', async () => {
    port.listImportRuns.mockResolvedValue([run]);
    port.listImportRunRows.mockResolvedValue(rows);
    port.getBankFedTransactionIds.mockResolvedValue([]);
    port.undoImportRun.mockResolvedValue(2);
    page();

    await userEvent.click(await screen.findByRole('button', { name: 'Undo this import…' }));
    // The untouched two are ticked; the re-filed one is added by hand, and
    // one untouched row is taken off.
    await userEvent.click(await screen.findByRole('checkbox', { name: /Re-filed one/ }));
    await userEvent.click(screen.getByRole('checkbox', { name: /Fed one/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Move 2 transactions to the Trash' }));

    await waitFor(() => expect(port.undoImportRun).toHaveBeenCalledTimes(1));
    const [runId, ids] = port.undoImportRun.mock.calls[0];
    expect(runId).toBe('run');
    expect([...ids].sort()).toEqual(['a', 'b']);
    expect(app.refreshAccountsAndTransactions).toHaveBeenCalled();
    expect(port.listImportRuns).toHaveBeenCalledTimes(2);
    expect(toast.showSuccess).toHaveBeenCalledWith('2 transactions moved to the Trash');
  });

  it('names the closed account a file went into', async () => {
    port.listImportRuns.mockResolvedValue([{ ...run, accountId: 'old' }]);
    page();

    expect(await screen.findByText(/into Holiday savings \(closed\)/)).toBeInTheDocument();
  });

  it('will not remove nothing', async () => {
    port.listImportRuns.mockResolvedValue([run]);
    port.listImportRunRows.mockResolvedValue([rows[1]]);
    port.getBankFedTransactionIds.mockResolvedValue([]);
    page();

    await userEvent.click(await screen.findByRole('button', { name: 'Undo this import…' }));

    expect(await screen.findByText('Nothing is ticked, so nothing would be removed.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Move 0 transactions to the Trash/ })).toBeDisabled();
  });

  it('offers no undo for an import with nothing left in the account', async () => {
    port.listImportRuns.mockResolvedValue([{ ...run, rowsInLedger: 0, rowsInTrash: 3, undoneAt: new Date('2026-12-03T09:00:00Z') }]);
    page();

    expect(await screen.findByText('november.csv')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Undo this import…' })).not.toBeInTheDocument();
    expect(screen.getByText(/3 in the Trash/)).toBeInTheDocument();
  });
});
