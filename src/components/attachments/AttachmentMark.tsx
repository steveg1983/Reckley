import React from 'react';
import { useAttachedTransactions } from '@service';
import { PaperclipIcon } from '../icons';

/** The paperclip on a row whose transaction has a file. */
export default function AttachmentMark({ transactionId }: { transactionId: string }): React.JSX.Element | null {
  if (!useAttachedTransactions().has(transactionId)) return null;
  return (
    <span title="Has a file attached" className="inline-flex shrink-0 align-middle ml-1.5 text-gray-500 dark:text-gray-400">
      <PaperclipIcon size={14} />
      <span className="sr-only">has a file attached</span>
    </span>
  );
}
