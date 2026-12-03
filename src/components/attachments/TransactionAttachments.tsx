import React, { useCallback, useEffect, useRef, useState } from 'react';
import { PaperclipIcon } from '../icons';
import AttachmentItem from './AttachmentItem';
import {
  AttachmentError,
  attachFile,
  attachmentBytesUsed,
  canKeepAttachments,
  listTransactionAttachments,
  type Attachment
} from '../../services/attachments/attachmentStore';
import { ATTACHMENT_ACCEPT, refuseAttachment } from '../../services/attachments/attachmentRules';
import { useHoldsPlan } from '../../hooks/useHoldsPro';
import { isDemoMode } from '../../utils/demoData';
import { formatCount } from '../../utils/localeFormat';

export interface TransactionAttachmentsProps {
  transactionId: string;
}

/**
 * The files attached to one transaction, in the transaction editor.
 *
 * Owner's rulings, 3 Dec 2026: kept with the account, pictures and PDFs, and
 * nothing read out of them. A chosen file is saved AT ONCE: it is a fact
 * about the transaction, not a field of the form around it, so neither Save
 * nor Cancel decides whether it stays. (Until this component, the Attach
 * button here chose a file and saved nothing.)
 *
 * An account whose plan has ended can open and delete what it has, and is
 * told why it cannot add. The public demo has no account to keep a file
 * with, and says so in a line.
 */
export default function TransactionAttachments({ transactionId }: TransactionAttachmentsProps): React.JSX.Element {
  const holdsPlan = useHoldsPlan();
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState<string | null>(null);
  const [problems, setProblems] = useState<string[]>([]);
  const fileInput = useRef<HTMLInputElement>(null);
  const available = canKeepAttachments() && !isDemoMode();

  const load = useCallback(async (): Promise<void> => {
    if (!available) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      setAttachments(await listTransactionAttachments(transactionId));
    } catch (error) {
      setProblems([error instanceof AttachmentError ? error.message : 'Attachments could not be read.']);
    } finally {
      setLoading(false);
    }
  }, [available, transactionId]);

  useEffect(() => {
    void load();
  }, [load]);

  const attachChosen = async (event: React.ChangeEvent<HTMLInputElement>): Promise<void> => {
    const files = Array.from(event.target.files ?? []);
    // Cleared so the same file can be chosen again after a failure.
    event.target.value = '';
    if (files.length === 0) return;

    const failed: string[] = [];
    let used: number;
    try {
      used = await attachmentBytesUsed();
    } catch (error) {
      setProblems([error instanceof AttachmentError ? error.message : 'Attachments could not be read.']);
      return;
    }

    for (const file of files) {
      const refusal = refuseAttachment(file, used);
      if (refusal) {
        failed.push(refusal);
        continue;
      }
      setSending(file.name);
      try {
        const saved = await attachFile(transactionId, file);
        used += saved.sizeBytes;
        setAttachments(current => [...current, saved]);
      } catch (error) {
        const sentence = error instanceof AttachmentError ? error.message : 'The file could not be attached.';
        failed.push(sentence.startsWith(file.name) ? sentence : `${file.name}: ${sentence}`);
      }
    }
    setSending(null);
    setProblems(failed);
  };

  // The whole section, heading and grid cell included: the editor asks
  // `@service` for it and draws nothing of its own, so the device edition's
  // empty answer leaves no heading over an empty box.
  const section = (body: React.ReactNode): React.JSX.Element => (
    <div className="md:col-span-12">
      <p className="flex items-center gap-2 text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
        <PaperclipIcon size={16} />
        Attachments
      </p>
      <div className="bg-gray-50 dark:bg-gray-700/50 rounded-lg p-4">{body}</div>
    </div>
  );

  if (!available) {
    return section(
      <p className="text-sm text-gray-700 dark:text-gray-300">
        {isDemoMode()
          ? 'Attachments are kept with an account, and the demo has none behind it.'
          : 'Sign in to attach files to this transaction.'}
      </p>
    );
  }

  return section(
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-sm text-gray-700 dark:text-gray-300">
          {loading
            ? 'Reading attachments…'
            : attachments.length === 0
              ? 'No files attached.'
              : `${formatCount(attachments.length)} ${attachments.length === 1 ? 'file' : 'files'} attached.`}
        </span>
        {holdsPlan !== false && (
          <>
            <input
              ref={fileInput}
              type="file"
              multiple
              accept={ATTACHMENT_ACCEPT}
              onChange={attachChosen}
              className="hidden"
              aria-label="Choose files to attach"
            />
            <button
              type="button"
              onClick={() => fileInput.current?.click()}
              disabled={sending !== null}
              className="flex items-center gap-2 px-3 py-2 text-sm font-medium bg-gray-100 dark:bg-gray-700 text-gray-800 dark:text-gray-200 rounded-lg hover:bg-gray-200 dark:hover:bg-gray-600 disabled:opacity-50"
            >
              <PaperclipIcon size={16} />
              Attach a file
            </button>
          </>
        )}
      </div>

      {holdsPlan === false && (
        <p className="text-sm text-gray-700 dark:text-gray-300">
          Your plan has ended, so files can be opened and deleted but not added.
        </p>
      )}

      {sending !== null && (
        <p role="status" className="text-sm text-gray-700 dark:text-gray-300">
          Attaching {sending}…
        </p>
      )}

      {problems.length > 0 && (
        <ul role="alert" className="space-y-1">
          {problems.map(problem => (
            <li key={problem} className="text-sm text-red-700 dark:text-red-400">
              {problem}
            </li>
          ))}
        </ul>
      )}

      {attachments.length > 0 && (
        <ul className="space-y-2">
          {attachments.map(attachment => (
            <AttachmentItem
              key={attachment.id}
              attachment={attachment}
              onDeleted={id => setAttachments(current => current.filter(item => item.id !== id))}
            />
          ))}
        </ul>
      )}

      <p className="text-xs text-gray-600 dark:text-gray-400">
        Pictures and PDFs, up to 10 MB each. A file is saved as soon as it is chosen, and kept with your account.
      </p>
    </div>
  );
}
