/**
 * What may be attached, and how much: the app's copy of the rules the
 * database holds (supabase/migrations/20261203180000_attachments.sql).
 *
 * Owner's rulings, 3 Dec 2026: pictures and PDFs only, 10 MB a file, 1 GB per
 * account. The database refuses what breaks them whatever this file says;
 * this is so a person is told before a file is sent, in a sentence, and not
 * after by a named refusal.
 *
 * Pure, and free of the cloud: nothing here knows where a file is kept.
 */
import { formatCount, formatTenths } from '../../utils/localeFormat';

/** 10 MB a file, as the storage bucket and the table's CHECK. */
export const ATTACHMENT_MAX_FILE_BYTES = 10 * 1024 * 1024;

/** 1 GB per account, as the insert trigger and the confirmation. */
export const ATTACHMENT_ALLOWANCE_BYTES = 1024 * 1024 * 1024;

/** The types the table and the bucket admit, in the table's order. */
export const ATTACHMENT_MIME_TYPES = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
  'image/heic',
  'image/heif',
  'application/pdf'
] as const;

export type AttachmentMimeType = (typeof ATTACHMENT_MIME_TYPES)[number];

/** What a file picker is asked to offer. */
export const ATTACHMENT_ACCEPT = ATTACHMENT_MIME_TYPES.join(',');

/**
 * A browser reports no type at all for a file it does not know (an iPhone's
 * .heic on some desktops), so the extension answers when the type is silent.
 * A type that IS reported is never overruled by the name.
 */
const TYPE_BY_EXTENSION: Readonly<Record<string, AttachmentMimeType>> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  gif: 'image/gif',
  heic: 'image/heic',
  heif: 'image/heif',
  pdf: 'application/pdf'
};

const isAttachmentMimeType = (value: string): value is AttachmentMimeType =>
  (ATTACHMENT_MIME_TYPES as readonly string[]).includes(value);

interface FileFacts {
  name: string;
  type: string;
  size: number;
}

/** The type a file would be stored as, or null when it is not one we keep. */
export function attachmentMimeType(file: Pick<FileFacts, 'name' | 'type'>): AttachmentMimeType | null {
  const reported = file.type.trim().toLowerCase();
  if (reported === 'image/jpg') return 'image/jpeg';
  if (reported !== '') return isAttachmentMimeType(reported) ? reported : null;
  const extension = file.name.includes('.') ? file.name.slice(file.name.lastIndexOf('.') + 1).toLowerCase() : '';
  return TYPE_BY_EXTENSION[extension] ?? null;
}

/** A size for a person to read: "640 KB", "1.4 MB", "1 GB". */
export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${formatCount(bytes)} B`;
  if (bytes < 1024 * 1024) return `${formatCount(Math.round(bytes / 1024))} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${formatTenths(bytes / (1024 * 1024))} MB`;
  return `${formatTenths(bytes / (1024 * 1024 * 1024))} GB`;
}

/**
 * Why this file cannot be attached, as a sentence for the person, or null
 * when it can. `usedBytes` is what is already held, and `allowance` the most
 * that may be: null where only the disk decides.
 */
export function refuseAttachment(file: FileFacts, usedBytes: number, allowance: number | null): string | null {
  if (attachmentMimeType(file) === null) {
    return `${file.name} was not attached. Attachments can be pictures or PDFs.`;
  }
  if (file.size === 0) {
    return `${file.name} was not attached. The file is empty.`;
  }
  if (file.size > ATTACHMENT_MAX_FILE_BYTES) {
    return `${file.name} was not attached. It is ${formatBytes(file.size)}, and a file can be up to 10 MB.`;
  }
  if (allowance !== null && usedBytes + file.size > allowance) {
    return `${file.name} was not attached. It would take this account past its 1 GB of attachments. Delete some to make room.`;
  }
  return null;
}

/** Whether a stored type can be shown as a picture by a browser's own <img>. */
export const isPictureType = (mimeType: string): boolean => mimeType.startsWith('image/');

/**
 * The database's named refusals, as sentences. A name not listed here is one
 * whose own message is already written for a person.
 */
export const ATTACHMENT_REFUSALS: ReadonlyMap<string, string> = new Map([
  ['attachment_allowance_full', 'This file would take the account past its 1 GB of attachments. Delete some to make room.'],
  ['attachment_uploads_unfinished', 'Too many uploads were started and not finished. Try again in a few minutes.'],
  ['attachment_transaction_not_found', 'That transaction is no longer in this account, so the file was not attached.'],
  ['attachment_file_missing', 'The file did not arrive. Try attaching it again.'],
  ['attachment_too_large', 'A file can be up to 10 MB.'],
  ['plan_required', 'This account holds no plan, so files can be opened and deleted but not added.']
]);

/** What to tell a person about a failure from the database or from storage. */
export function attachmentFailureSentence(error: unknown): string {
  const message =
    typeof error === 'object' && error !== null && 'message' in error && typeof error.message === 'string'
      ? error.message
      : '';
  const name = message.split(':', 1)[0].trim();
  const known = ATTACHMENT_REFUSALS.get(name);
  if (known) return known;
  // Storage's own refusals: the bucket's size cap and its row security.
  if (/exceeded the maximum allowed size/i.test(message)) return 'A file can be up to 10 MB.';
  if (/row-level security/i.test(message)) return 'The file could not be saved to this account. Nothing was attached.';
  return 'The file could not be attached. Check the connection and try again.';
}
