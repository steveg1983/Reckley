/** The Audit Logs page over the ledger's record. Every name and figure is invented. */
import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { LedgerHistoryEntry, LedgerHistoryPage } from '../../types/ledgerHistory';
import AuditLogs from './AuditLogs';

const port = vi.hoisted(() => ({ listLedgerHistory: vi.fn(), listClosedAccounts: vi.fn() }));
const app = vi.hoisted(() => ({
  accounts: [{ id: 'acc', name: 'Everyday', currency: 'GBP' }],
  categories: []
}));
vi.mock('@data', () => ({ dataPort: port }));
vi.mock('../../contexts/AppContextSupabase', () => ({ useApp: () => app }));

const renamed = (id: string, before: string, after: string): LedgerHistoryEntry => ({
  id,
  at: new Date('2026-12-01T10:00:00Z'),
  action: 'update',
  subject: { kind: 'named', what: 'category', before, after }
});
const page = (entries: LedgerHistoryEntry[], next: string | null = null): LedgerHistoryPage => ({ recorded: true, entries, next });

beforeEach(() => {
  vi.clearAllMocks();
  port.listClosedAccounts.mockResolvedValue([]);
});

describe('the Audit Logs page', () => {
  it('shows a change with what it was and what it became, then the older ones', async () => {
    port.listLedgerHistory
      .mockResolvedValueOnce(page([renamed('a', 'Food', 'Groceries')], 'cursor'))
      .mockResolvedValueOnce(page([renamed('b', 'Car', 'Motoring')]));
    render(<AuditLogs />);

    expect(await screen.findByText('Food')).toBeInTheDocument();
    expect(screen.getByText(/Category changed/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Show older changes' }));

    expect(await screen.findByText('Car')).toBeInTheDocument();
    expect(screen.getByText('Food')).toBeInTheDocument();
    expect(port.listLedgerHistory).toHaveBeenLastCalledWith({ limit: 50, after: 'cursor' });
    expect(screen.queryByRole('button', { name: 'Show older changes' })).not.toBeInTheDocument();
  });

  it('asks the ledger to narrow, and blames the filters when nothing matches', async () => {
    port.listLedgerHistory.mockResolvedValue(page([]));
    render(<AuditLogs />);
    expect(await screen.findByText('No changes have been recorded yet')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('What happened'), { target: { value: 'delete' } });
    fireEvent.change(screen.getByLabelText('Search'), { target: { value: 'kettle' } });

    expect(await screen.findByText('No changes match these filters')).toBeInTheDocument();
    await waitFor(() =>
      expect(port.listLedgerHistory).toHaveBeenLastCalledWith({ limit: 50, action: 'delete', search: 'kettle' })
    );
    fireEvent.click(await screen.findByRole('button', { name: 'Clear filters' }));
    expect(await screen.findByText('No changes have been recorded yet')).toBeInTheDocument();
  });

  it('drops an answer to a question that has since been changed', async () => {
    let answerFirst: (value: LedgerHistoryPage) => void = () => undefined;
    port.listLedgerHistory
      .mockReturnValueOnce(new Promise<LedgerHistoryPage>(resolve => { answerFirst = resolve; }))
      .mockResolvedValueOnce(page([renamed('b', 'Car', 'Motoring')]));
    render(<AuditLogs />);
    fireEvent.change(screen.getByLabelText('What'), { target: { value: 'category' } });
    expect(await screen.findByText('Car')).toBeInTheDocument();

    answerFirst(page([renamed('a', 'Food', 'Groceries')]));
    await Promise.resolve();
    expect(screen.queryByText('Food')).not.toBeInTheDocument();
  });

  it('says a failed read, and tries again', async () => {
    port.listLedgerHistory.mockRejectedValueOnce(new Error('The record could not be reached.')).mockResolvedValue(page([renamed('a', 'Food', 'Groceries')]));
    render(<AuditLogs />);
    expect(await screen.findByRole('alert')).toHaveTextContent('The record could not be reached.');
    expect(screen.queryByText('No changes have been recorded yet')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('Food')).toBeInTheDocument();
  });

  it('does not call a ledger that keeps no record an unchanged one', async () => {
    port.listLedgerHistory.mockResolvedValue({ recorded: false, entries: [], next: null });
    render(<AuditLogs />);
    expect(await screen.findByText('No record of changes is kept here')).toBeInTheDocument();
    expect(screen.queryByLabelText('Search')).not.toBeInTheDocument();
  });
});
