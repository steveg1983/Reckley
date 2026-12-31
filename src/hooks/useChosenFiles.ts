import { useCallback, useEffect, useState } from 'react';
import { attachToTransaction } from '@service';
import { tellUser } from '../utils/askUser';

/**
 * The files chosen in an add form, and what happens to them once the
 * transaction is saved.
 *
 * `attachTo` never rejects. By then the money is in the ledger, and a form that
 * reported a failure would be pressed again and record it twice: so the person
 * is told, by name, what was not attached.
 */
export function useChosenFiles(isOpen: boolean): {
  files: File[];
  setFiles: (files: File[]) => void;
  attachTo: (transactionId: string) => Promise<void>;
} {
  const [files, setFiles] = useState<File[]>([]);

  // A form opened again starts with none.
  useEffect(() => {
    if (!isOpen) setFiles([]);
  }, [isOpen]);

  const attachTo = useCallback(
    async (transactionId: string): Promise<void> => {
      if (files.length === 0) return;
      const problems = await attachToTransaction(transactionId, files).catch(() => [
        'The files could not be attached.'
      ]);
      if (problems.length > 0) {
        tellUser(
          'Saved, without every file',
          `The transaction was saved. ${problems.join(' ')} Open the transaction to attach a file to it.`
        );
      }
    },
    [files]
  );

  return { files, setFiles, attachTo };
}
