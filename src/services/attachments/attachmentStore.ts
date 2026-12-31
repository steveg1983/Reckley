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
import { ATTACHMENT_ALLOWANCE_BYTES, attachmentFailureSentence, attachmentMimeType, refuseAttachment } from './attachmentRules';
import { AttachmentError, attachEach, type Attachment, type AttachmentStore, type AttachmentUse } from './attachmentPlace';
import { cloudAttachmentMarks } from './cloudAttachmentMarks';

/** The storage bucket, as the migration names it. */
const BUCKET = 'attachments';

const COLUMNS = 'id, transaction_id, file_name, mime_type, size_bytes, uploaded_at';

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
async function listTransactionAttachments(transactionId: string): Promise<Attachment[]> {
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
 * What the account holds, in bytes, counting files in the Trash and uploads
 * still in flight, as the database's own sum does.
 */
export async function attachmentBytesUsed(): Promise<AttachmentUse> {
  const client = requireClient();
  const owner = requireOwner();
  const { rows, error } = await readEveryPage((from, to) => client
    .from('attachments')
    .select('size_bytes, trashed_transaction_id')
    .eq('user_id', owner)
    .order('id', { ascending: true })
    .range(from, to));
  if (error) throw new AttachmentError(READ_FAILED);
  const used = { total: 0, inTrash: 0 };
  for (const row of rows) {
    const size = typeof row.size_bytes === 'number' ? row.size_bytes : Number(row.size_bytes);
    if (!Number.isFinite(size)) continue;
    used.total += size;
    if (typeof row.trashed_transaction_id === 'string') used.inTrash += size;
  }
  return used;
}

/**
 * Attach one file to a transaction. Resolves with the confirmed attachment,
 * or rejects with an `AttachmentError` whose message is for the person.
 */
async function attachFile(transactionId: string, file: File): Promise<Attachment> {
  const client = requireClient();
  const owner = requireOwner();

  const mimeType = attachmentMimeType(file);
  const refusal = refuseAttachment(file, 0, ATTACHMENT_ALLOWANCE_BYTES);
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
async function removeAttachment(attachmentId: string): Promise<void> {
  const client = requireClient();
  const owner = requireOwner();
  const { error } = await client.from('attachments').delete().eq('id', attachmentId).eq('user_id', owner);
  if (error) throw new AttachmentError('The attachment could not be deleted. Check the connection and try again.');
}

/** The file itself, to show or to save. */
async function fetchAttachmentFile(attachment: Pick<Attachment, 'id' | 'mimeType'>): Promise<Blob> {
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

/** The account's attachments, as the screens use them. */
export const cloudAttachmentStore: AttachmentStore = cloudAttachmentMarks.watch({
  list: listAttachments,
  listFor: listTransactionAttachments,
  used: attachmentBytesUsed,
  attach: attachFile,
  remove: removeAttachment,
  open: fetchAttachmentFile,
  allowance: ATTACHMENT_ALLOWANCE_BYTES
});

/** Files chosen while their transaction was being added: a sentence for each that did not go in. */
export const attachToCloudTransaction = async (transactionId: string, files: readonly File[]): Promise<string[]> =>
  (await attachEach(cloudAttachmentStore, transactionId, files, refuseAttachment)).problems;
