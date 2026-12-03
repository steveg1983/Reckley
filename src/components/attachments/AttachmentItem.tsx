import React, { useEffect, useState } from 'react';
import { DeleteIcon, DownloadIcon, FileTextIcon, ImageIcon } from '../icons';
import {
  AttachmentError,
  fetchAttachmentFile,
  removeAttachment,
  type Attachment
} from '../../services/attachments/attachmentStore';
import { formatBytes, isPictureType } from '../../services/attachments/attachmentRules';

interface AttachmentItemProps {
  attachment: Attachment;
  /** Called once the row is gone from the account. */
  onDeleted: (attachmentId: string) => void;
  /** A second line under the name: the Documents page says which transaction. */
  detail?: React.ReactNode;
}

const sentenceOf = (error: unknown, fallback: string): string =>
  error instanceof AttachmentError ? error.message : fallback;

/**
 * One attached file: its name and size, and what can be done with it.
 *
 * A picture can be shown in place; any file can be saved; either can be
 * deleted after a second press. Shown in place and not in a dialog because
 * this row is drawn inside the transaction editor, which is already one.
 *
 * Every button says `type="button"`: the editor is a <form>, and an untyped
 * button inside one submits it.
 */
export default function AttachmentItem({ attachment, onDeleted, detail }: AttachmentItemProps): React.JSX.Element {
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

  const togglePreview = async (): Promise<void> => {
    if (previewUrl) {
      setPreviewUrl(null);
      return;
    }
    setBusy('view');
    setProblem(null);
    try {
      const file = await fetchAttachmentFile(attachment);
      setPreviewUrl(URL.createObjectURL(file));
    } catch (error) {
      setProblem(sentenceOf(error, 'The file could not be opened.'));
    } finally {
      setBusy(null);
    }
  };

  const save = async (): Promise<void> => {
    setBusy('save');
    setProblem(null);
    try {
      const file = await fetchAttachmentFile(attachment);
      const url = URL.createObjectURL(file);
      const link = window.document.createElement('a');
      link.href = url;
      link.download = attachment.fileName;
      link.click();
      // Released on a later turn: the click only starts the save.
      window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch (error) {
      setProblem(sentenceOf(error, 'The file could not be downloaded.'));
    } finally {
      setBusy(null);
    }
  };

  const remove = async (): Promise<void> => {
    setBusy('delete');
    setProblem(null);
    try {
      await removeAttachment(attachment.id);
      onDeleted(attachment.id);
    } catch (error) {
      setProblem(sentenceOf(error, 'The attachment could not be deleted.'));
      setBusy(null);
      setConfirmingDelete(false);
    }
  };

  const quiet =
    'px-2 py-1.5 text-sm font-medium text-gray-700 dark:text-gray-200 rounded-md hover:bg-gray-100 dark:hover:bg-gray-600 disabled:opacity-50';

  return (
    <li className="bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-lg p-3">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <div className="flex items-center gap-2 min-w-0 flex-1">
          {picture ? (
            <ImageIcon size={18} className="shrink-0 text-gray-500 dark:text-gray-400" />
          ) : (
            <FileTextIcon size={18} className="shrink-0 text-gray-500 dark:text-gray-400" />
          )}
          <div className="min-w-0">
            <p className="text-sm font-medium text-gray-900 dark:text-white truncate">{attachment.fileName}</p>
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
            {picture && (
              <button type="button" onClick={togglePreview} disabled={busy !== null} className={quiet}>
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

      {previewUrl && (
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
