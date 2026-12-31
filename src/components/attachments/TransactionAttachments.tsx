import React, { useCallback, useEffect, useRef, useState } from 'react';
import { PaperclipIcon } from '../icons';
import AttachmentItem from './AttachmentItem';
import { attachEach, attachmentProblem, type Attachment, type AttachmentStore } from '../../services/attachments/attachmentPlace';
import { ATTACHMENT_ACCEPT, refuseAttachment } from '../../services/attachments/attachmentRules';
import { formatCount } from '../../utils/localeFormat';

/** The section's heading and box, for whatever an edition has to say in it. */
export function AttachmentsSection({ children }: { children: React.ReactNode }): React.JSX.Element {
  return (
    <div className="md:col-span-12">
      <p className="flex items-center gap-2 text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
        <PaperclipIcon size={16} />
        Attachments
      </p>
      <div className="bg-gray-50 dark:bg-gray-700/50 rounded-lg p-4">{children}</div>
    </div>
  );
}

/** The button that chooses files, and the picker behind it. */
export function ChooseFiles({ onChoose, disabled = false }: {
  onChoose: (files: File[]) => void;
  disabled?: boolean;
}): React.JSX.Element {
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      <input
        ref={input}
        type="file"
        multiple
        accept={ATTACHMENT_ACCEPT}
        onChange={event => {
          const files = Array.from(event.target.files ?? []);
          // Cleared so the same file can be chosen again after a failure.
          event.target.value = '';
          if (files.length > 0) onChoose(files);
        }}
        className="hidden"
        aria-label="Choose files to attach"
      />
      <button
        type="button"
        onClick={() => input.current?.click()}
        disabled={disabled}
        className="flex items-center gap-2 px-3 py-2 text-sm font-medium bg-gray-100 dark:bg-gray-700 text-gray-800 dark:text-gray-200 rounded-lg hover:bg-gray-200 dark:hover:bg-gray-600 disabled:opacity-50"
      >
        <PaperclipIcon size={16} />
        Attach a file
      </button>
    </>
  );
}

export function AttachmentProblems({ problems }: { problems: readonly string[] }): React.JSX.Element | null {
  if (problems.length === 0) return null;
  return (
    <ul role="alert" className="space-y-1">
      {problems.map(problem => (
        <li key={problem} className="text-sm text-red-700 dark:text-red-400">
          {problem}
        </li>
      ))}
    </ul>
  );
}

interface TransactionAttachmentsProps {
  store: AttachmentStore;
  transactionId: string;
  /** Why a file cannot be added here, or null when it can. */
  whyNot: string | null;
  /** Where the files are, to finish "Pictures and PDFs, up to 10 MB each." */
  kept: string;
}

/**
 * The files attached to one transaction, in the transaction editor.
 *
 * Owner's rulings, 3 Dec 2026: pictures and PDFs, and nothing read out of
 * them. A chosen file is saved AT ONCE: it is a fact
 * about the transaction, not a field of the form around it, so neither Save
 * nor Cancel decides whether it stays.
 *
 * Where they are kept is the edition's, handed in: `CloudAttachments` and
 * `src/desktop/DeviceAttachments`. A read that failed is said, and is never
 * also "No files attached".
 */
export default function TransactionAttachments({ store, transactionId, whyNot, kept }: TransactionAttachmentsProps): React.JSX.Element {
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState<string | null>(null);
  const [unread, setUnread] = useState<string | null>(null);
  const [problems, setProblems] = useState<string[]>([]);

  const load = useCallback(async (): Promise<void> => {
    setLoading(true);
    setUnread(null);
    try {
      setAttachments(await store.listFor(transactionId));
    } catch (error) {
      setUnread(attachmentProblem(error, 'Attachments could not be read.'));
    } finally {
      setLoading(false);
    }
  }, [store, transactionId]);

  useEffect(() => {
    void load();
  }, [load]);

  const attachChosen = async (files: File[]): Promise<void> => {
    setProblems([]);
    const { saved, problems: failed } = await attachEach(store, transactionId, files, refuseAttachment, setSending);
    if (saved.length > 0) setAttachments(current => [...current, ...saved]);
    setProblems(failed);
  };

  return (
    <AttachmentsSection>
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          {unread === null ? (
            <span className="text-sm text-gray-700 dark:text-gray-300">
              {loading
                ? 'Reading attachments…'
                : attachments.length === 0
                  ? 'No files attached.'
                  : `${formatCount(attachments.length)} ${attachments.length === 1 ? 'file' : 'files'} attached.`}
            </span>
          ) : (
            <span role="alert" className="text-sm text-red-700 dark:text-red-400">
              {unread}{' '}
              <button type="button" onClick={() => void load()} className="underline font-medium">
                Try again
              </button>
            </span>
          )}
          {whyNot === null && <ChooseFiles onChoose={files => void attachChosen(files)} disabled={sending !== null} />}
        </div>

        {whyNot !== null && <p className="text-sm text-gray-700 dark:text-gray-300">{whyNot}</p>}

        {sending !== null && (
          <p role="status" className="text-sm text-gray-700 dark:text-gray-300">
            Attaching {sending}…
          </p>
        )}

        <AttachmentProblems problems={problems} />

        {attachments.length > 0 && (
          <ul className="space-y-2">
            {attachments.map(attachment => (
              <AttachmentItem
                key={attachment.id}
                store={store}
                attachment={attachment}
                onDeleted={id => setAttachments(current => current.filter(item => item.id !== id))}
              />
            ))}
          </ul>
        )}

        <p className="text-xs text-gray-600 dark:text-gray-400">
          Pictures and PDFs, up to 10 MB each. A file is saved as soon as it is chosen, and {kept}.
        </p>
      </div>
    </AttachmentsSection>
  );
}
