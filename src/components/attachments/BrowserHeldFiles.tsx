import React, { useEffect, useState } from 'react';
import { indexedDBService } from '../../services/indexedDBService';
import { formatCount } from '../../utils/localeFormat';
import { formatBytes } from '../../services/attachments/attachmentRules';

interface HeldFile {
  id: string;
  fileName: string;
  fileSize: number;
}

const isHeldFile = (value: unknown): value is HeldFile =>
  typeof value === 'object' &&
  value !== null &&
  'id' in value &&
  typeof value.id === 'string' &&
  'fileName' in value &&
  typeof value.fileName === 'string' &&
  'fileSize' in value &&
  typeof value.fileSize === 'number';

/**
 * Files the OLD Documents page left in this browser.
 *
 * Until 3 Dec 2026 that page saved each uploaded file into this browser's own
 * database and could not show or download it again. Those files are a
 * person's, so they are not thrown away with the page that stranded them:
 * while any are still here, this lists them with the two things that can be
 * done, save one to the device or remove it. They belong to no transaction,
 * so they are not moved into the account for anybody.
 *
 * Draws nothing when the browser holds none, which is nearly always.
 */
export default function BrowserHeldFiles(): React.JSX.Element | null {
  const [files, setFiles] = useState<HeldFile[]>([]);
  const [problem, setProblem] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    void (async () => {
      try {
        await indexedDBService.init();
        const all = await indexedDBService.getAll<unknown>('documents');
        if (live) setFiles(all.filter(isHeldFile));
      } catch {
        // A browser with no such database holds no such files.
      }
    })();
    return () => {
      live = false;
    };
  }, []);

  if (files.length === 0) return null;

  const save = async (file: HeldFile): Promise<void> => {
    setProblem(null);
    try {
      const blob = await indexedDBService.getBlob(file.id);
      if (!blob) {
        setProblem(`${file.fileName} is listed but its contents are not in this browser any more.`);
        return;
      }
      const url = URL.createObjectURL(blob);
      const link = window.document.createElement('a');
      link.href = url;
      link.download = file.fileName;
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch {
      setProblem(`${file.fileName} could not be read from this browser.`);
    }
  };

  const remove = async (file: HeldFile): Promise<void> => {
    setProblem(null);
    try {
      await indexedDBService.delete('documents', file.id);
      await indexedDBService.delete('documentBlobs', file.id);
      await indexedDBService.delete('documentBlobs', `${file.id}-thumb`);
      setFiles(current => current.filter(item => item.id !== file.id));
    } catch {
      setProblem(`${file.fileName} could not be removed from this browser.`);
    }
  };

  const quiet =
    'px-2 py-1.5 text-sm font-medium text-gray-700 dark:text-gray-200 rounded-md hover:bg-gray-100 dark:hover:bg-gray-600';

  return (
    <section aria-labelledby="browser-held-files" className="bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-xl p-4">
      <h2 id="browser-held-files" className="font-semibold text-gray-900 dark:text-white">
        {formatCount(files.length)} {files.length === 1 ? 'file' : 'files'} kept only in this browser
      </h2>
      <p className="text-sm text-gray-700 dark:text-gray-300 mt-1">
        The earlier Documents page saved these here and not with your account, so no other device has them and
        clearing this browser&apos;s data would lose them. Download any you want to keep. To attach one to a
        transaction, download it and attach it from that transaction.
      </p>
      {problem && (
        <p role="alert" className="mt-2 text-sm text-red-700 dark:text-red-400">
          {problem}
        </p>
      )}
      <ul className="mt-3 space-y-2">
        {files.map(file => (
          <li key={file.id} className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-sm text-gray-900 dark:text-white min-w-0 truncate">
              {file.fileName} <span className="text-gray-600 dark:text-gray-400">· {formatBytes(file.fileSize)}</span>
            </span>
            <span className="flex items-center gap-1">
              <button type="button" onClick={() => void save(file)} className={quiet}>
                Download
              </button>
              <button type="button" onClick={() => void remove(file)} className={quiet}>
                Remove from this browser
              </button>
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
