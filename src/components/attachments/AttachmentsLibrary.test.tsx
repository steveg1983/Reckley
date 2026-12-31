import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import AttachmentsLibrary from './AttachmentsLibrary';
import { AttachmentError, type Attachment, type AttachmentStore } from '../../services/attachments/attachmentPlace';
import { saveFile } from '../../utils/saveFile';
import { zipFiles } from '../../utils/zipFiles';

vi.mock('../../contexts/AppContextSupabase', () => ({
  useApp: () => ({
    transactions: [{ id: 't1', accountId: 'acc', description: 'Boiler / service', date: new Date('2026-11-03T00:00:00Z') }]
  })
}));
vi.mock('../../utils/saveFile', () => ({ saveFile: vi.fn().mockResolvedValue(undefined) }));
vi.mock('../../utils/zipFiles', () => ({ zipFiles: vi.fn().mockResolvedValue(new Blob()) }));

const MB = 1024 * 1024;
const file = (id: string): Attachment => ({
  id, transactionId: 't1', fileName: `${id}.pdf`, mimeType: 'application/pdf', sizeBytes: MB, uploadedAt: new Date(0)
});

const store = {
  list: vi.fn(),
  listFor: vi.fn(),
  used: vi.fn(),
  attach: vi.fn(),
  remove: vi.fn(),
  open: vi.fn(),
  allowance: 1024 * MB
} satisfies AttachmentStore;

const draw = () => render(<MemoryRouter><AttachmentsLibrary store={store} /></MemoryRouter>);

describe('the Documents list', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    store.list.mockResolvedValue([file('invoice'), file('photo')]);
    store.used.mockResolvedValue({ total: 5 * MB, inTrash: 3 * MB });
    store.open.mockResolvedValue(new Blob(['x']));
  });

  it('counts files in the Trash in the space used, and says so', async () => {
    draw();
    expect(await screen.findByText(/2 files, using 5 MB of 1 GB\./)).toHaveTextContent(
      '3 MB of that is files whose transactions are in the Trash.'
    );
  });

  it('says a read failed, and never also that there are none', async () => {
    store.list.mockRejectedValueOnce(new AttachmentError('Attachments could not be read.'));
    draw();
    expect(await screen.findByRole('alert')).toHaveTextContent('Attachments could not be read.');
    expect(screen.queryByText(/0 files/)).not.toBeInTheDocument();
    expect(screen.queryByText('No attachments yet')).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText(/2 files/)).toBeInTheDocument();
  });

  it('downloads every file under a name that says what it is, and names any it could not', async () => {
    store.open.mockResolvedValueOnce(new Blob(['x'])).mockRejectedValueOnce(new Error('gone'));
    draw();
    await userEvent.click(await screen.findByRole('button', { name: 'Download all' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      '1 of 2 files could not be read, so it is not in the download: photo.pdf.'
    );
    expect(vi.mocked(zipFiles).mock.calls[0][0].map(entry => entry.name)).toEqual([
      '2026-11-03 Boiler - service, invoice.pdf'
    ]);
    expect(saveFile).toHaveBeenCalledTimes(1);
  });
});
