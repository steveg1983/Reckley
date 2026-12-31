import React, { useState } from 'react';
import { DeleteIcon, FileTextIcon, ImageIcon } from '../icons';
import { AttachmentProblems, AttachmentsSection, ChooseFiles } from './TransactionAttachments';
import { attachmentMimeType, formatBytes, isPictureType, refuseAttachment } from '../../services/attachments/attachmentRules';

/**
 * Files chosen for a transaction that is not saved yet.
 *
 * Unlike the section in an existing transaction, nothing is kept until the form
 * is: there is nothing yet for a file to belong to. The form holds the files and
 * attaches them once the transaction has an id (`hooks/useChosenFiles`).
 */
export default function NewTransactionAttachments({ files, onChange, whyNot }: {
  files: readonly File[];
  onChange: (files: File[]) => void;
  whyNot: string | null;
}): React.JSX.Element {
  const [problems, setProblems] = useState<string[]>([]);

  const choose = (chosen: File[]): void => {
    const refusals = chosen.map(file => refuseAttachment(file, 0, null));
    setProblems(refusals.flatMap(refusal => refusal ?? []));
    onChange([...files, ...chosen.filter((_, index) => refusals[index] === null)]);
  };

  return (
    <AttachmentsSection>
      <div className="space-y-3">
        {whyNot === null ? (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-sm text-gray-700 dark:text-gray-300">
              {files.length === 0
                ? 'Pictures and PDFs, up to 10 MB each.'
                : 'Attached when the transaction is saved.'}
            </span>
            <ChooseFiles onChoose={choose} />
          </div>
        ) : (
          <p className="text-sm text-gray-700 dark:text-gray-300">{whyNot}</p>
        )}

        <AttachmentProblems problems={problems} />

        {files.length > 0 && (
          <ul className="space-y-2">
            {files.map((file, index) => (
              <li
                key={`${file.name}-${file.lastModified}-${index}`}
                className="flex items-center gap-2 bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-lg p-3"
              >
                {isPictureType(attachmentMimeType(file) ?? '') ? (
                  <ImageIcon size={18} className="shrink-0 text-gray-500 dark:text-gray-400" />
                ) : (
                  <FileTextIcon size={18} className="shrink-0 text-gray-500 dark:text-gray-400" />
                )}
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium text-gray-900 dark:text-white truncate">{file.name}</p>
                  <p className="text-xs text-gray-600 dark:text-gray-400">{formatBytes(file.size)}</p>
                </div>
                <button
                  type="button"
                  onClick={() => onChange(files.filter((_, at) => at !== index))}
                  aria-label={`Do not attach ${file.name}`}
                  className="inline-flex items-center gap-1 px-2 py-1.5 text-sm font-medium text-gray-700 dark:text-gray-200 rounded-md hover:bg-gray-100 dark:hover:bg-gray-600"
                >
                  <DeleteIcon size={14} />
                  Remove
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </AttachmentsSection>
  );
}
