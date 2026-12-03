import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import TransactionAttachments from './TransactionAttachments';
import type { Attachment } from '../../services/attachments/attachmentStore';

const store = vi.hoisted(() => ({
  canKeepAttachments: vi.fn(() => true),
  listTransactionAttachments: vi.fn(),
  attachmentBytesUsed: vi.fn(),
  attachFile: vi.fn(),
  removeAttachment: vi.fn(),
  fetchAttachmentFile: vi.fn()
}));
const plan = vi.hoisted(() => ({ holds: true as boolean | null }));
const demo = vi.hoisted(() => ({ on: false }));

vi.mock('../../services/attachments/attachmentStore', () => {
  class AttachmentError extends Error {}
  return { ...store, AttachmentError };
});
vi.mock('../../hooks/useHoldsPro', () => ({ useHoldsPlan: () => plan.holds }));
vi.mock('../../utils/demoData', () => ({ isDemoMode: () => demo.on }));

const receipt: Attachment = {
  id: 'a1',
  transactionId: 't1',
  fileName: 'boiler-invoice.pdf',
  mimeType: 'application/pdf',
  sizeBytes: 640 * 1024,
  uploadedAt: new Date('2026-12-01T10:00:00Z')
};

const pdf = (name: string, size = 2048): File => {
  const file = new File(['x'], name, { type: 'application/pdf' });
  Object.defineProperty(file, 'size', { value: size });
  return file;
};

describe('TransactionAttachments', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    plan.holds = true;
    demo.on = false;
    store.canKeepAttachments.mockReturnValue(true);
    store.listTransactionAttachments.mockResolvedValue([receipt]);
    store.attachmentBytesUsed.mockResolvedValue(0);
  });

  it("lists the transaction's files with their size", async () => {
    render(<TransactionAttachments transactionId="t1" />);

    expect(await screen.findByText('boiler-invoice.pdf')).toBeInTheDocument();
    expect(screen.getByText('640 KB')).toBeInTheDocument();
    expect(screen.getByText('1 file attached.')).toBeInTheDocument();
    expect(store.listTransactionAttachments).toHaveBeenCalledWith('t1');
  });

  it('saves a chosen file at once and adds it to the list', async () => {
    const saved: Attachment = { ...receipt, id: 'a2', fileName: 'receipt.pdf', sizeBytes: 2048 };
    store.attachFile.mockResolvedValue(saved);
    render(<TransactionAttachments transactionId="t1" />);
    await screen.findByText('boiler-invoice.pdf');

    const file = pdf('receipt.pdf');
    await userEvent.upload(screen.getByLabelText('Choose files to attach'), file);

    expect(await screen.findByText('receipt.pdf')).toBeInTheDocument();
    expect(store.attachFile).toHaveBeenCalledWith('t1', file);
    expect(screen.getByText('2 files attached.')).toBeInTheDocument();
  });

  it('refuses a file over 10 MB in a sentence, without sending it', async () => {
    render(<TransactionAttachments transactionId="t1" />);
    await screen.findByText('boiler-invoice.pdf');

    await userEvent.upload(screen.getByLabelText('Choose files to attach'), pdf('scan.pdf', 11 * 1024 * 1024));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'scan.pdf was not attached. It is 11 MB, and a file can be up to 10 MB.'
    );
    expect(store.attachFile).not.toHaveBeenCalled();
  });

  it('refuses a file that would pass the 1 GB allowance', async () => {
    store.attachmentBytesUsed.mockResolvedValue(1024 * 1024 * 1024 - 1000);
    render(<TransactionAttachments transactionId="t1" />);
    await screen.findByText('boiler-invoice.pdf');

    await userEvent.upload(screen.getByLabelText('Choose files to attach'), pdf('one-more.pdf', 2048));

    expect(await screen.findByRole('alert')).toHaveTextContent('past its 1 GB of attachments');
    expect(store.attachFile).not.toHaveBeenCalled();
  });

  it('asks before deleting, and deletes on the second press', async () => {
    store.removeAttachment.mockResolvedValue(undefined);
    render(<TransactionAttachments transactionId="t1" />);
    await screen.findByText('boiler-invoice.pdf');

    await userEvent.click(screen.getByRole('button', { name: 'Delete boiler-invoice.pdf' }));
    expect(store.removeAttachment).not.toHaveBeenCalled();

    const question = screen.getByRole('group', { name: 'Delete boiler-invoice.pdf?' });
    await userEvent.click(within(question).getByRole('button', { name: 'Yes, delete' }));

    await waitFor(() => expect(screen.queryByText('boiler-invoice.pdf')).not.toBeInTheDocument());
    expect(store.removeAttachment).toHaveBeenCalledWith('a1');
    expect(screen.getByText('No files attached.')).toBeInTheDocument();
  });

  it('lets an account whose plan has ended open and delete, and says why it cannot add', async () => {
    plan.holds = false;
    render(<TransactionAttachments transactionId="t1" />);

    expect(await screen.findByText('boiler-invoice.pdf')).toBeInTheDocument();
    expect(screen.getByText('Your plan has ended, so files can be opened and deleted but not added.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Attach a file' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Delete boiler-invoice.pdf' })).toBeInTheDocument();
  });

  it('holds nothing back while the plan is not yet known', async () => {
    plan.holds = null;
    render(<TransactionAttachments transactionId="t1" />);

    await screen.findByText('boiler-invoice.pdf');
    expect(screen.getByRole('button', { name: 'Attach a file' })).toBeInTheDocument();
  });

  it('tells a demo visitor in a line, and asks the server nothing', () => {
    demo.on = true;
    render(<TransactionAttachments transactionId="t1" />);

    expect(screen.getByText('Attachments are kept with an account, and the demo has none behind it.')).toBeInTheDocument();
    expect(store.listTransactionAttachments).not.toHaveBeenCalled();
  });

  it('every button is typed, so none submits the editor it sits in', async () => {
    const onSubmit = vi.fn((event: React.FormEvent) => event.preventDefault());
    render(
      <form onSubmit={onSubmit}>
        <TransactionAttachments transactionId="t1" />
      </form>
    );
    await screen.findByText('boiler-invoice.pdf');

    for (const button of screen.getAllByRole('button')) {
      expect(button).toHaveAttribute('type', 'button');
    }
  });
});
