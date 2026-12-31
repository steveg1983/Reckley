import { createInvokeTransport, readEnvelope, type Invoke } from '../services/local/coreTransport';
import { currentDeviceDocument, requireDeviceDocument } from '../services/local/deviceDocument';
import { createAttachmentMarks } from '../services/attachments/attachmentMarks';
import { AttachmentError, type Attachment, type AttachmentStore } from '../services/attachments/attachmentPlace';
import { attachmentMimeType, refuseAttachment } from '../services/attachments/attachmentRules';
import type { SendFile } from './tauriShell';

/**
 * Attachments on a desktop: files in a folder beside the ledger.
 *
 * The ledger lists them; the shell reads and writes them
 * (`apps/desktop/src-tauri/src/attachments.rs`). This file asks for a file by
 * its attachment's id and never says where one is.
 */
interface Shell {
  invoke: Invoke;
  sendFile: SendFile;
}

let shell: Shell | null = null;

/** Called once by `main.tsx`, which is where the shell's door is found. */
export const installAttachmentShell = (doors: Shell): void => {
  shell = doors;
};

const requireShell = (): Shell => {
  if (shell === null) throw new AttachmentError('Attachments are only kept inside the Reckley app.');
  return shell;
};

const worded = (error: unknown, fallback: string): AttachmentError => {
  if (error instanceof AttachmentError) return error;
  if (typeof error === 'string' && error !== '') return new AttachmentError(error);
  return new AttachmentError(error instanceof Error && error.message !== '' ? error.message : fallback);
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const toAttachment = (row: unknown): Attachment => {
  if (isRecord(row)) {
    const { id, transaction_id, file_name, mime_type, size_bytes, uploaded_at } = row;
    if (
      typeof id === 'string' && typeof transaction_id === 'string' && typeof file_name === 'string' &&
      typeof mime_type === 'string' && typeof size_bytes === 'number' && typeof uploaded_at === 'string'
    ) {
      return {
        id,
        transactionId: transaction_id,
        fileName: file_name,
        mimeType: mime_type,
        sizeBytes: size_bytes,
        uploadedAt: new Date(uploaded_at)
      };
    }
  }
  throw new AttachmentError('The ledger answered with a file this version cannot read.');
};

const ask = async (verb: string, payload: Record<string, unknown> = {}): Promise<unknown> => {
  const { owner } = requireDeviceDocument().identity;
  return createInvokeTransport(requireShell().invoke).call(verb, { ...payload, user_id: owner });
};

const readAll = async (): Promise<{ attachments: Attachment[]; inTrash: number }> => {
  try {
    const result = await ask('list_attachments');
    const answer = isRecord(result) ? result.answer : null;
    if (!isRecord(answer) || !Array.isArray(answer.attachments) || typeof answer.trashed_bytes !== 'number') {
      throw new AttachmentError('Attachments could not be read.');
    }
    return { attachments: answer.attachments.map(toAttachment), inTrash: answer.trashed_bytes };
  } catch (error) {
    throw worded(error, 'Attachments could not be read.');
  }
};

const listAttachments = async (): Promise<Attachment[]> => (await readAll()).attachments;

export const deviceAttachmentMarks = createAttachmentMarks(
  () => currentDeviceDocument()?.identity.path ?? null,
  listAttachments
);

export const deviceAttachmentStore: AttachmentStore = deviceAttachmentMarks.watch({
  list: listAttachments,
  async listFor(transactionId) {
    return (await listAttachments()).filter(item => item.transactionId === transactionId).reverse();
  },
  async used() {
    const { attachments, inTrash } = await readAll();
    return { total: attachments.reduce((sum, item) => sum + item.sizeBytes, inTrash), inTrash };
  },
  async attach(transactionId, file) {
    const refusal = refuseAttachment(file, 0, null);
    if (refusal !== null) throw new AttachmentError(refusal);
    try {
      const answer = await requireShell().sendFile('attachment_add', new Uint8Array(await file.arrayBuffer()), {
        transactionId,
        fileName: file.name.trim().slice(0, 255),
        mimeType: attachmentMimeType(file) ?? ''
      });
      return toAttachment(readEnvelope('attachment_add', answer));
    } catch (error) {
      throw worded(error, 'The file could not be attached.');
    }
  },
  async remove(attachmentId) {
    try {
      await ask('delete_attachment', { id: attachmentId });
    } catch (error) {
      throw worded(error, 'The attachment could not be deleted.');
    }
  },
  async open({ id, mimeType }) {
    try {
      const bytes = await requireShell().invoke('attachment_read', { id });
      if (!(bytes instanceof ArrayBuffer)) throw new AttachmentError('The file could not be opened.');
      return new Blob([bytes], { type: mimeType });
    } catch (error) {
      throw worded(error, 'The file could not be opened.');
    }
  },
  allowance: null
});

/** The folder's own name, as `attachments.rs` makes it: "My money attachments". */
export const attachmentFolderName = (): string => {
  const file = requireDeviceDocument().identity.path.split(/[\\/]/).pop() ?? '';
  const dot = file.lastIndexOf('.');
  return `${dot > 0 ? file.slice(0, dot) : file} attachments`;
};
