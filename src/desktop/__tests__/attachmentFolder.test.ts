import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../services/local/deviceDocument', () => {
  const document = { identity: { owner: 'owner-1', path: '/Users/sam/Money/My money.db' } };
  return { currentDeviceDocument: () => document, requireDeviceDocument: () => document };
});

import { attachmentFolderName, deviceAttachmentStore, installAttachmentShell } from '../attachmentFolder';
import { tauriSendFile } from '../tauriShell';

const row = (id: string, transactionId: string, size: number) => ({
  id,
  transaction_id: transactionId,
  file_name: `${id}.pdf`,
  mime_type: 'application/pdf',
  size_bytes: size,
  uploaded_at: '2026-12-01T10:00:00.000Z'
});

const invoke = vi.fn();
const sendFile = vi.fn();
const receipt = new File(['%PDF'], 'receipt.pdf', { type: 'application/pdf' });
// jsdom's files cannot be read; a browser's can.
Object.defineProperty(receipt, 'arrayBuffer', { value: async () => new TextEncoder().encode('%PDF').buffer });

describe('attachments in the folder beside a ledger', () => {
  beforeEach(() => {
    invoke.mockReset();
    sendFile.mockReset();
    installAttachmentShell({ invoke, sendFile });
  });

  it("lists a transaction's own files oldest first, and counts the Trash in what is used", async () => {
    invoke.mockResolvedValue({
      ok: true,
      result: { answer: { attachments: [row('b', 't1', 20), row('x', 't2', 5), row('a', 't1', 10)], trashed_bytes: 7 } }
    });
    expect((await deviceAttachmentStore.listFor('t1')).map(item => item.id)).toEqual(['a', 'b']);
    expect(await deviceAttachmentStore.used()).toEqual({ total: 42, inTrash: 7 });
    expect(invoke).toHaveBeenCalledWith('wealth_core_invoke', {
      verb: 'list_attachments',
      payload: { user_id: 'owner-1' }
    });
  });

  it('sends the file itself, and says a refusal in the shell’s own words', async () => {
    sendFile.mockResolvedValueOnce({ ok: true, result: row('n', 't1', 4) });
    await deviceAttachmentStore.attach('t1', receipt);
    const [command, bytes, facts] = sendFile.mock.calls[0];
    expect(command).toBe('attachment_add');
    expect(new TextDecoder().decode(bytes)).toBe('%PDF');
    expect(facts).toEqual({
      transactionId: 't1',
      fileName: 'receipt.pdf',
      mimeType: 'application/pdf'
    });

    sendFile.mockResolvedValueOnce({ ok: false, error: { code: 'license_expired', message: 'Your licence has ended.' } });
    await expect(deviceAttachmentStore.attach('t1', receipt)).rejects.toThrow('Your licence has ended.');
  });

  it('says where a missing file should have been', async () => {
    invoke.mockRejectedValue('receipt.pdf is not in the folder “My money attachments”.');
    await expect(deviceAttachmentStore.open({ id: 'a', mimeType: 'application/pdf' })).rejects.toThrow(
      'is not in the folder'
    );
    expect(attachmentFolderName()).toBe('My money attachments');
  });

  it('puts a name in any alphabet into a header, which holds plain letters only', async () => {
    const core = { invoke: vi.fn().mockResolvedValue(null) };
    vi.stubGlobal('__TAURI__', { core });
    await tauriSendFile()?.('attachment_add', new Uint8Array(1), { fileName: 'Café 🧾.pdf' });
    const { facts } = core.invoke.mock.calls[0][2].headers;
    expect(facts).toMatch(/^[\x20-\x7e]+$/);
    expect(JSON.parse(facts)).toEqual({ fileName: 'Café 🧾.pdf' });
    vi.unstubAllGlobals();
  });
});
