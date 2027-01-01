import React, { useEffect, useState } from 'react';
import { DeleteIcon, DownloadIcon, FileTextIcon, ImageIcon } from '../icons';
import { attachmentProblem, type Attachment, type AttachmentStore } from '../../services/attachments/attachmentPlace';
import { formatBytes, isPictureType } from '../../services/attachments/attachmentRules';
import { saveFile } from '../../utils/saveFile';

interface AttachmentItemProps {
  store: AttachmentStore;
  attachment: Attachment;
  /** Called once the row is gone from the account. */
  onDeleted: (attachmentId: string) => void;
  /** A second line under the name: the Documents page says which transaction. */
  detail?: React.ReactNode;
}

const PDF = 'application/pdf';

/**
 * One attached file: its name and size, and what can be done with it.
 *
 * A picture or a PDF can be shown in place; any file can be saved; either can
 * be deleted after a second press. A PDF is shown by the browser's own viewer,
 * so one that has none is offered the download alone. Shown in place and not in a dialog because
 * this row is drawn inside the transaction editor, which is already one.
 *
 * Every button says `type="button"`: the editor is a <form>, and an untyped
 * button inside one submits it.
 */
export default function AttachmentItem({ store, attachment, onDeleted, detail }: AttachmentItemProps): React.JSX.Element {
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [busy, setBusy] = useState<'view' | 'save' | 'delete' | null>(null);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  // The preview's object URL is released when it is replaced and when the row
  // leaves the screen.
  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  const picture = isPictureType(attachment.mimeType);
  const canView = picture || (attachment.mimeType === PDF && navigator.pdfViewerEnabled !== false);

  const togglePreview = async (): Promise<void> => {
    if (previewUrl) {
      setPreviewUrl(null);
      return;
    }
    setBusy('view');
    setProblem(null);
    try {
      const file = await store.open(attachment);
      // Typed by the ledger and never by the bytes: what is drawn inside this
      // page is a picture or a PDF, whatever the stored file calls itself.
      setPreviewUrl(URL.createObjectURL(new Blob([file], { type: attachment.mimeType })));
    } catch (error) {
      setProblem(attachmentProblem(error, 'The file could not be opened.'));
    } finally {
      setBusy(null);
    }
  };

  const save = async (): Promise<void> => {
    setBusy('save');
    setProblem(null);
    try {
      await saveFile(await store.open(attachment), attachment.fileName);
    } catch (error) {
      setProblem(attachmentProblem(error, 'The file could not be downloaded.'));
    } finally {
      setBusy(null);
    }
  };

  const remove = async (): Promise<void> => {
    setBusy('delete');
    setProblem(null);
    try {
      await store.remove(attachment.id);
      onDeleted(attachment.id);
    } catch (error) {
      setProblem(attachmentProblem(error, 'The attachment could not be deleted.'));
      setBusy(null);
      setConfirmingDelete(false);
    }
  };

  const quiet =
    'px-2 py-1.5 text-sm font-medium text-gray-700 dark:text-gray-200 rounded-md hover:bg-gray-100 dark:hover:bg-gray-600 disabled:opacity-50';

  return (
    <li className="bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-lg p-3">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        {/* The name has the row on a phone; its buttons take the next. */}
        <div className="flex items-center gap-2 min-w-0 basis-full sm:basis-0 sm:flex-1">
          {picture ? (
            <ImageIcon size={18} className="shrink-0 text-gray-500 dark:text-gray-400" />
          ) : (
            <FileTextIcon size={18} className="shrink-0 text-gray-500 dark:text-gray-400" />
          )}
          <div className="min-w-0">
            <p className="text-sm font-medium text-gray-900 dark:text-white break-words sm:truncate">{attachment.fileName}</p>
            <p className="text-xs text-gray-600 dark:text-gray-400">
              {formatBytes(attachment.sizeBytes)}
              {detail ? <> · {detail}</> : null}
            </p>
          </div>
        </div>

        {confirmingDelete ? (
          <div className="flex items-center gap-2" role="group" aria-label={`Delete ${attachment.fileName}?`}>
            <span className="text-sm text-gray-700 dark:text-gray-300">Delete this file?</span>
            <button type="button" onClick={remove} disabled={busy !== null} className={`${quiet} text-red-700 dark:text-red-400`}>
              {busy === 'delete' ? 'Deleting…' : 'Yes, delete'}
            </button>
            <button type="button" onClick={() => setConfirmingDelete(false)} disabled={busy !== null} className={quiet}>
              Keep
            </button>
          </div>
        ) : (
          <div className="flex items-center gap-1">
            {canView && (
              <button type="button" onClick={togglePreview} disabled={busy !== null} className={quiet} aria-label={`${previewUrl ? 'Hide' : 'View'} ${attachment.fileName}`}>
                {busy === 'view' ? 'Opening…' : previewUrl ? 'Hide' : 'View'}
              </button>
            )}
            <button
              type="button"
              onClick={save}
              disabled={busy !== null}
              className={`${quiet} inline-flex items-center gap-1`}
              aria-label={`Download ${attachment.fileName}`}
            >
              <DownloadIcon size={14} />
              {busy === 'save' ? 'Downloading…' : 'Download'}
            </button>
            <button
              type="button"
              onClick={() => setConfirmingDelete(true)}
              disabled={busy !== null}
              className={`${quiet} inline-flex items-center gap-1`}
              aria-label={`Delete ${attachment.fileName}`}
            >
              <DeleteIcon size={14} />
              Delete
            </button>
          </div>
        )}
      </div>

      {problem && (
        <p role="alert" className="mt-2 text-sm text-red-700 dark:text-red-400">
          {problem}
        </p>
      )}

      {previewUrl && !picture && (
        <>
          <iframe
            src={previewUrl}
            title={attachment.fileName}
            className="mt-3 w-full h-[70vh] rounded-lg border border-gray-200 dark:border-gray-700 bg-white"
          />
          {navigator.maxTouchPoints > 0 && (
            <p className="mt-2 text-xs text-gray-600 dark:text-gray-400">
              Some phones and tablets show only the first page here. Download the file to see the rest.
            </p>
          )}
        </>
      )}

      {previewUrl && picture && (
        <div className="mt-3 bg-gray-100 dark:bg-gray-700 rounded-lg p-2 max-h-96 overflow-auto">
          <img
            src={previewUrl}
            alt={attachment.fileName}
            className="max-w-full h-auto mx-auto"
            onError={() => {
              setPreviewUrl(null);
              setProblem('This browser cannot show that picture. Download it to open it.');
            }}
          />
        </div>
      )}
    </li>
  );
}
