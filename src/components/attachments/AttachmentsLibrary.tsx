import React, { useEffect, useMemo, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import AttachmentItem from './AttachmentItem';
import { DownloadIcon } from '../icons';
import { useApp } from '../../contexts/AppContextSupabase';
import {
  attachmentProblem,
  type Attachment,
  type AttachmentStore,
  type AttachmentUse
} from '../../services/attachments/attachmentPlace';
import { formatBytes } from '../../services/attachments/attachmentRules';
import { formatDate } from '../../utils/dateFormatter';
import { ledgerDayOf } from '../../utils/dayKey';
import { todayIsoDay } from '../../utils/futureDate';
import { formatCount } from '../../utils/localeFormat';
import { saveFile } from '../../utils/saveFile';
import { buildTransactionRegisterPath } from '../../utils/transactionDeepLink';
import { zipFiles, type ZipEntry } from '../../utils/zipFiles';

/** From this share of the allowance up, the page says how much room is left. */
const NEARLY_FULL = 0.9;

/** What a file may not be called on a Mac or on Windows. */
const NOT_IN_A_NAME = /[\\/:*?"<>|\p{Cc}]/gu;

interface AttachmentsLibraryProps {
  store: AttachmentStore;
  /** What the edition has to say above the list, if anything. */
  note?: React.ReactNode;
}

/**
 * Every file attached to a transaction, newest first: the Documents page.
 *
 * Owner's ruling, 3 Dec 2026: one list, each file linking to its transaction.
 * A file is attached FROM its transaction, so this page adds none; it is where
 * a person finds one again, saves it or deletes it, takes a copy of them all,
 * and sees how much room they use, the Trash's share included.
 */
export default function AttachmentsLibrary({ store, note }: AttachmentsLibraryProps): React.JSX.Element {
  const { transactions } = useApp();
  const location = useLocation();
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const [used, setUsed] = useState<AttachmentUse>({ total: 0, inTrash: 0 });
  const [loading, setLoading] = useState(true);
  const [unread, setUnread] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [gathering, setGathering] = useState<number | null>(null);
  const [notSaved, setNotSaved] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const { allowance } = store;

  useEffect(() => {
    let live = true;
    setLoading(true);
    setUnread(null);
    void (async () => {
      try {
        const [all, use] = await Promise.all([store.list(), store.used()]);
        if (!live) return;
        setAttachments(all);
        setUsed(use);
      } catch (error) {
        if (live) setUnread(attachmentProblem(error, 'Attachments could not be read.'));
      } finally {
        if (live) setLoading(false);
      }
    })();
    return () => {
      live = false;
    };
  }, [store, attempt]);

  const transactionsById = useMemo(
    () => new Map(transactions.map(transaction => [transaction.id, transaction])),
    [transactions]
  );

  const shown = useMemo(() => {
    const wanted = search.trim().toLowerCase();
    if (wanted === '') return attachments;
    return attachments.filter(item => {
      const transaction = transactionsById.get(item.transactionId);
      return (
        item.fileName.toLowerCase().includes(wanted) ||
        (transaction?.description ?? '').toLowerCase().includes(wanted)
      );
    });
  }, [attachments, search, transactionsById]);

  const removed = (id: string): void => {
    const gone = attachments.find(item => item.id === id);
    setAttachments(current => current.filter(item => item.id !== id));
    if (gone) setUsed(current => ({ ...current, total: Math.max(0, current.total - gone.sizeBytes) }));
  };

  /** "2026-11-03 Boiler service, invoice.pdf": in date order, and found without this page. */
  const nameInCopy = (attachment: Attachment): string => {
    const transaction = transactionsById.get(attachment.transactionId);
    const name = transaction
      ? `${ledgerDayOf(transaction.date)} ${transaction.description.trim().slice(0, 60)}, ${attachment.fileName}`
      : attachment.fileName;
    return name.replace(NOT_IN_A_NAME, '-');
  };

  const downloadAll = async (): Promise<void> => {
    setNotSaved(null);
    const entries: ZipEntry[] = [];
    const missed: string[] = [];
    try {
      for (const [index, attachment] of attachments.entries()) {
        setGathering(index + 1);
        try {
          entries.push({
            name: nameInCopy(attachment),
            blob: await store.open(attachment),
            date: attachment.uploadedAt
          });
        } catch {
          missed.push(attachment.fileName);
        }
      }
      if (entries.length > 0) {
        await saveFile(await zipFiles(entries), `Reckley attachments ${todayIsoDay()}.zip`);
      }
      if (missed.length > 0) {
        setNotSaved(
          `${formatCount(missed.length)} of ${formatCount(attachments.length)} files could not be read, so ` +
            `${missed.length === 1 ? 'it is' : 'they are'} not in the download: ${missed.join(', ')}.`
        );
      }
    } catch {
      setNotSaved('Nothing was downloaded. Download the files one at a time instead.');
    } finally {
      setGathering(null);
    }
  };

  const detailFor = (attachment: Attachment): React.ReactNode => {
    const transaction = transactionsById.get(attachment.transactionId);
    if (!transaction) return `attached ${formatDate(attachment.uploadedAt)}`;
    return (
      <Link
        to={buildTransactionRegisterPath(transaction.accountId, transaction.id, location.search)}
        className="underline text-gray-800 dark:text-gray-200"
      >
        {transaction.description}, {formatDate(transaction.date)}
      </Link>
    );
  };

  return (
    <div className="space-y-4">
      {note}

      <div className="flex flex-wrap items-center justify-between gap-3">
        {unread === null ? (
          <p className="text-sm text-gray-700 dark:text-gray-300">
            {loading
              ? 'Reading attachments…'
              : `${formatCount(attachments.length)} ${attachments.length === 1 ? 'file' : 'files'}, using ${formatBytes(used.total)}${
                  allowance === null ? '' : ` of ${formatBytes(allowance)}`
                }.`}
            {!loading && used.inTrash > 0 && (
              <> {formatBytes(used.inTrash)} of that is files whose transactions are in the Trash.</>
            )}
            {!loading && allowance !== null && used.total >= allowance * NEARLY_FULL && (
              <> {formatBytes(Math.max(0, allowance - used.total))} left: delete some to make room.</>
            )}
          </p>
        ) : (
          <p role="alert" className="text-sm text-red-700 dark:text-red-400">
            {unread}{' '}
            <button type="button" onClick={() => setAttempt(count => count + 1)} className="underline font-medium">
              Try again
            </button>
          </p>
        )}
        {attachments.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
            <button
              type="button"
              onClick={() => void downloadAll()}
              disabled={gathering !== null}
              className="flex items-center gap-2 px-3 py-2 text-sm font-medium bg-gray-100 dark:bg-gray-700 text-gray-800 dark:text-gray-200 rounded-lg hover:bg-gray-200 dark:hover:bg-gray-600 disabled:opacity-50"
            >
              <DownloadIcon size={16} />
              {gathering === null
                ? 'Download all'
                : `Reading ${formatCount(gathering)} of ${formatCount(attachments.length)}…`}
            </button>
            <input
              type="search"
              aria-label="Search attachments by file or transaction"
              placeholder="Search by file or transaction"
              spellCheck={false}
              autoCapitalize="none"
              value={search}
              onChange={event => setSearch(event.target.value)}
              className="w-full sm:w-72 px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg dark:bg-gray-700 dark:text-white"
            />
          </div>
        )}
      </div>

      {notSaved !== null && (
        <p role="alert" className="text-sm text-red-700 dark:text-red-400">
          {notSaved}
        </p>
      )}

      {!loading && unread === null && attachments.length === 0 && (
        <div className="bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-xl p-6">
          <p className="font-medium text-gray-900 dark:text-white">No attachments yet</p>
          <p className="text-sm text-gray-700 dark:text-gray-300 mt-1">
            Open a transaction and choose Attach a file to keep a receipt, an invoice or a statement with it.
            Pictures and PDFs, up to 10 MB each.
          </p>
        </div>
      )}

      {attachments.length > 0 && shown.length === 0 && (
        <p className="text-sm text-gray-700 dark:text-gray-300">
          None of the {formatCount(attachments.length)} {attachments.length === 1 ? 'file matches' : 'files match'} that search.
        </p>
      )}

      {shown.length > 0 && (
        <ul className="space-y-2">
          {shown.map(attachment => (
            <AttachmentItem
              key={attachment.id}
              store={store}
              attachment={attachment}
              detail={detailFor(attachment)}
              onDeleted={removed}
            />
          ))}
        </ul>
      )}
    </div>
  );
}
