import { act, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { createAttachmentMarks } from './attachmentMarks';
import type { Attachment, AttachmentStore } from './attachmentPlace';

const file = (id: string, transactionId: string): Attachment => ({
  id, transactionId, fileName: `${id}.pdf`, mimeType: 'application/pdf', sizeBytes: 1, uploadedAt: new Date(0)
});

const store: AttachmentStore = {
  list: async () => [],
  listFor: async () => [],
  used: async () => ({ total: 0, inTrash: 0 }),
  attach: async (transactionId, chosen) => file(chosen.name, transactionId),
  remove: async () => {},
  open: async () => new Blob(),
  allowance: null
};

describe('the paperclip on a row', () => {
  it('is asked for once, follows what is added, and stays while one file is left', async () => {
    const read = vi.fn().mockResolvedValue([file('a', 't1')]);
    const marks = createAttachmentMarks(() => 'owner', read);
    const watched = marks.watch(store);
    const Row = ({ id }: { id: string }) => <p>{marks.useMarks().has(id) ? `${id} has one` : `${id} has none`}</p>;
    render(<><Row id="t1" /><Row id="t2" /></>);

    expect(await screen.findByText('t1 has one')).toBeInTheDocument();
    expect(read).toHaveBeenCalledTimes(1);

    await act(async () => { await watched.attach('t2', new File([], 'b')); await watched.attach('t2', new File([], 'c')); });
    expect(screen.getByText('t2 has one')).toBeInTheDocument();
    await act(async () => { await watched.remove('b'); });
    expect(screen.getByText('t2 has one')).toBeInTheDocument();
    await act(async () => { await watched.remove('c'); });
    expect(screen.getByText('t2 has none')).toBeInTheDocument();
  });

  it('asks nothing when there is nobody to ask for', () => {
    const read = vi.fn();
    const marks = createAttachmentMarks(() => null, read);
    const Row = () => <p>{marks.useMarks().size}</p>;
    render(<Row />);
    expect(read).not.toHaveBeenCalled();
  });
});
