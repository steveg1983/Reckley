/**
 * A place attachments are kept: what the screens need from it, and nothing
 * about where it is. In a browser it is the account's storage on the server
 * (`attachmentStore`); in the desktop edition it is a folder beside the ledger
 * file (`src/desktop/attachmentFolder`).
 */

export interface Attachment {
  id: string;
  transactionId: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  uploadedAt: Date;
}

/** A failure already worded for a person. */
export class AttachmentError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'AttachmentError';
  }
}

/** The person's sentence for a failure, or `fallback` for one with none. */
export const attachmentProblem = (error: unknown, fallback: string): string =>
  error instanceof AttachmentError ? error.message : fallback;

export interface AttachmentUse {
  /** Every byte held, files waiting in the Trash included. */
  total: number;
  /** The part of it held by files whose transaction is in the Trash. */
  inTrash: number;
}

export interface AttachmentStore {
  /** Every file attached to a transaction, newest first. Throws if it cannot tell. */
  list(): Promise<Attachment[]>;
  /** One transaction's files, oldest first. Throws if it cannot tell. */
  listFor(transactionId: string): Promise<Attachment[]>;
  used(): Promise<AttachmentUse>;
  attach(transactionId: string, file: File): Promise<Attachment>;
  remove(attachmentId: string): Promise<void>;
  open(attachment: Pick<Attachment, 'id' | 'mimeType'>): Promise<Blob>;
  /** The most it may hold, or null when only the disk decides. */
  readonly allowance: number | null;
}

/**
 * Attach several files to one transaction, one after another. Never rejects:
 * the files that went in are answered with a sentence for each that did not.
 */
export async function attachEach(
  store: AttachmentStore,
  transactionId: string,
  files: readonly File[],
  refuse: (file: File, usedBytes: number, allowance: number | null) => string | null,
  onSending: (fileName: string | null) => void = () => {}
): Promise<{ saved: Attachment[]; problems: string[] }> {
  const saved: Attachment[] = [];
  const problems: string[] = [];
  let used: number;
  try {
    used = (await store.used()).total;
  } catch (error) {
    return { saved, problems: [attachmentProblem(error, 'Attachments could not be read, so nothing was attached.')] };
  }
  for (const file of files) {
    const refusal = refuse(file, used, store.allowance);
    if (refusal !== null) {
      problems.push(refusal);
      continue;
    }
    onSending(file.name);
    try {
      const attachment = await store.attach(transactionId, file);
      used += attachment.sizeBytes;
      saved.push(attachment);
    } catch (error) {
      const sentence = attachmentProblem(error, 'The file could not be attached.');
      problems.push(sentence.startsWith(file.name) ? sentence : `${file.name}: ${sentence}`);
    }
  }
  onSending(null);
  return { saved, problems };
}
