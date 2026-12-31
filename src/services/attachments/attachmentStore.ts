/**
 * WHERE AN ATTACHMENT LIVES: the account, not the browser.
 *
 * Owner's ruling, 3 Dec 2026. Until then a file attached to a transaction was
 * kept, when it was kept at all, in one browser's IndexedDB: the Attach
 * button in the editor chose a file and never saved it, and the Documents
 * page saved files it could not show again. Now the file is an object in the
 * account's own private storage and the facts about it are a row
 * (supabase/migrations/20261203180000_attachments.sql).
 *
 * ── THE ORDER OF AN UPLOAD, AND WHY ─────────────────────────────────────────
 *   1. insert the row, unconfirmed (the database checks the allowance);
 *   2. upload the file under `<owner>/<row id>` (storage admits it only for
 *      that unconfirmed row);
 *   3. confirm (the database takes the size storage recorded).
 * If 2 or 3 fails the row is deleted again, and the server removes whatever
 * reached storage. A browser never deletes a file: it deletes the row, and
 * the server removes the object.
 *
 * This is the CLOUD half and it is reached only through `@service`: identity
 * and the database client are cloud ideas, and a desktop bundle may contain
 * neither.
 */
import { supabase } from '../api/supabaseClient';
import { readEveryPage } from '../api/everyPage';
import { userIdService } from '../userIdService';
import { attachmentFailureSentence, attachmentMimeType, refuseAttachment } from './attachmentRules';

/** The storage bucket, as the migration names it. */
const BUCKET = 'attachments';

const COLUMNS = 'id, transaction_id, file_name, mime_type, size_bytes, uploaded_at';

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

const requireClient = () => {
  if (!supabase) {
    throw new AttachmentError('Not connected, so attachments could not be reached.');
  }
  return supabase;
};

const requireOwner = (): string => {
  const owner = userIdService.getCurrentDatabaseUserId();
  if (!owner) {
    throw new AttachmentError('Not signed in, so attachments could not be reached.');
  }
  return owner;
};

/** Whether there is an account here to keep a file with. */
export const canKeepAttachments = (): boolean =>
  supabase !== null && userIdService.getCurrentDatabaseUserId() !== null;

const objectName = (owner: string, attachmentId: string): string => `${owner}/${attachmentId}`;

/** A confirmed row as the app's shape, or null for anything else. */
function toAttachment(row: Record<string, unknown>): Attachment | null {
  const { id, transaction_id, file_name, mime_type, size_bytes, uploaded_at } = row;
  if (
    typeof id !== 'string' ||
    typeof transaction_id !== 'string' ||
    typeof file_name !== 'string' ||
    typeof mime_type !== 'string' ||
    typeof uploaded_at !== 'string'
  ) {
    return null;
  }
  const size = typeof size_bytes === 'number' ? size_bytes : Number(size_bytes);
  if (!Number.isFinite(size)) return null;
  return {
    id,
    transactionId: transaction_id,
    fileName: file_name,
    mimeType: mime_type,
    sizeBytes: size,
    uploadedAt: new Date(uploaded_at)
  };
}

const READ_FAILED = 'Attachments could not be read. Check the connection and try again.';

/** Every confirmed attachment of the account, newest first. */
export async function listAttachments(): Promise<Attachment[]> {
  const client = requireClient();
  const owner = requireOwner();
  const { rows, error } = await readEveryPage((from, to) => client
    .from('attachments')
    .select(COLUMNS)
    .eq('user_id', owner)
    .not('uploaded_at', 'is', null)
    // A file whose transaction is in the Trash waits there with it
    // (20261204090000): it has no transaction to be listed under.
    .not('transaction_id', 'is', null)
    .order('uploaded_at', { ascending: false })
    .order('id', { ascending: true })
    .range(from, to));
  if (error) throw new AttachmentError(READ_FAILED);
  return rows.flatMap(row => toAttachment(row) ?? []);
}

/** One transaction's confirmed attachments, oldest first. */
export async function listTransactionAttachments(transactionId: string): Promise<Attachment[]> {
  const client = requireClient();
  const owner = requireOwner();
  const { data, error } = await client
    .from('attachments')
    .select(COLUMNS)
    .eq('user_id', owner)
    .eq('transaction_id', transactionId)
    .not('uploaded_at', 'is', null)
    .order('uploaded_at', { ascending: true });
  if (error) throw new AttachmentError(READ_FAILED);
  return (data ?? []).flatMap(row => toAttachment(row) ?? []);
}

/**
 * What the account holds, in bytes, counting uploads still in flight as the
 * database's own sum does.
 */
export async function attachmentBytesUsed(): Promise<number> {
  const client = requireClient();
  const owner = requireOwner();
  const { rows, error } = await readEveryPage((from, to) => client
    .from('attachments')
    .select('size_bytes')
    .eq('user_id', owner)
    .order('id', { ascending: true })
    .range(from, to));
  if (error) throw new AttachmentError(READ_FAILED);
  return rows.reduce((sum, row) => {
    const size = typeof row.size_bytes === 'number' ? row.size_bytes : Number(row.size_bytes);
    return Number.isFinite(size) ? sum + size : sum;
  }, 0);
}

/**
 * Attach one file to a transaction. Resolves with the confirmed attachment,
 * or rejects with an `AttachmentError` whose message is for the person.
 */
export async function attachFile(transactionId: string, file: File): Promise<Attachment> {
  const client = requireClient();
  const owner = requireOwner();

  const mimeType = attachmentMimeType(file);
  const refusal = refuseAttachment(file, 0);
  if (mimeType === null || refusal !== null) {
    throw new AttachmentError(refusal ?? `${file.name} was not attached. Attachments can be pictures or PDFs.`);
  }

  const inserted = await client
    .from('attachments')
    .insert({
      user_id: owner,
      transaction_id: transactionId,
      file_name: file.name.trim().slice(0, 255),
      mime_type: mimeType,
      size_bytes: file.size
    })
    .select('id')
    .single();
  const attachmentId = inserted.data?.id;
  if (inserted.error || typeof attachmentId !== 'string') {
    throw new AttachmentError(attachmentFailureSentence(inserted.error));
  }

  // From here a failure must take the row back, or it would sit unconfirmed
  // against the allowance until the server's sweep.
  const takeBack = async (): Promise<void> => {
    await client.from('attachments').delete().eq('id', attachmentId).eq('user_id', owner);
  };

  const uploaded = await client.storage
    .from(BUCKET)
    .upload(objectName(owner, attachmentId), file, { contentType: mimeType, upsert: false });
  if (uploaded.error) {
    await takeBack();
    throw new AttachmentError(attachmentFailureSentence(uploaded.error));
  }

  const confirmed = await client.rpc('confirm_attachment', { p_id: attachmentId });
  if (confirmed.error || typeof confirmed.data !== 'string') {
    await takeBack();
    throw new AttachmentError(attachmentFailureSentence(confirmed.error));
  }

  return {
    id: attachmentId,
    transactionId,
    fileName: file.name.trim().slice(0, 255),
    mimeType,
    sizeBytes: file.size,
    uploadedAt: new Date(confirmed.data)
  };
}

/** Delete an attachment. The server removes its file. */
export async function removeAttachment(attachmentId: string): Promise<void> {
  const client = requireClient();
  const owner = requireOwner();
  const { error } = await client.from('attachments').delete().eq('id', attachmentId).eq('user_id', owner);
  if (error) throw new AttachmentError('The attachment could not be deleted. Check the connection and try again.');
}

/** The file itself, to show or to save. */
export async function fetchAttachmentFile(attachment: Pick<Attachment, 'id' | 'mimeType'>): Promise<Blob> {
  const client = requireClient();
  const owner = requireOwner();
  const { data, error } = await client.storage.from(BUCKET).download(objectName(owner, attachment.id));
  if (error || !data) {
    throw new AttachmentError('The file could not be opened. Check the connection and try again.');
  }
  // Storage answers with the type it stored; a blob with none would be saved
  // by a browser under a guessed extension.
  return data.type ? data : new Blob([data], { type: attachment.mimeType });
}
