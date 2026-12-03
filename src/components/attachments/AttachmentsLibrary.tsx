import React, { useEffect, useMemo, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import AttachmentItem from './AttachmentItem';
import BrowserHeldFiles from './BrowserHeldFiles';
import NeedsAnAccount from '../NeedsAnAccount';
import { useApp } from '../../contexts/AppContextSupabase';
import {
  AttachmentError,
  canKeepAttachments,
  listAttachments,
  type Attachment
} from '../../services/attachments/attachmentStore';
import { ATTACHMENT_ALLOWANCE_BYTES, formatBytes } from '../../services/attachments/attachmentRules';
import { isDemoMode } from '../../utils/demoData';
import { formatDate } from '../../utils/dateFormatter';
import { formatCount } from '../../utils/localeFormat';
import { buildTransactionRegisterPath } from '../../utils/transactionDeepLink';

/** From this share of the allowance up, the page says how much room is left. */
const NEARLY_FULL = 0.9;

/**
 * Every file attached to a transaction, newest first: the Documents page.
 *
 * Owner's ruling, 3 Dec 2026: one list, each file linking to its transaction.
 * A file is attached FROM its transaction, so this page adds none; it is
 * where a person finds one again, saves it or deletes it, and sees how much
 * of the account's 1 GB is used.
 */
export default function AttachmentsLibrary(): React.JSX.Element {
  const { transactions } = useApp();
  const location = useLocation();
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const [loading, setLoading] = useState(true);
  const [problem, setProblem] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const available = canKeepAttachments() && !isDemoMode();

  useEffect(() => {
    if (!available) {
      setLoading(false);
      return;
    }
    let live = true;
    void (async () => {
      try {
        const all = await listAttachments();
        if (live) setAttachments(all);
      } catch (error) {
        if (live) setProblem(error instanceof AttachmentError ? error.message : 'Attachments could not be read.');
      } finally {
        if (live) setLoading(false);
      }
    })();
    return () => {
      live = false;
    };
  }, [available]);

  const transactionsById = useMemo(
    () => new Map(transactions.map(transaction => [transaction.id, transaction])),
    [transactions]
  );

  const usedBytes = useMemo(() => attachments.reduce((sum, item) => sum + item.sizeBytes, 0), [attachments]);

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

  if (!available) {
    return (
      <NeedsAnAccount consequence="Attachments are files kept with an account, on the transaction they belong to." />
    );
  }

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
      <BrowserHeldFiles />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-gray-700 dark:text-gray-300">
          {loading
            ? 'Reading attachments…'
            : `${formatCount(attachments.length)} ${attachments.length === 1 ? 'file' : 'files'}, using ${formatBytes(usedBytes)} of 1 GB.`}
          {!loading && usedBytes >= ATTACHMENT_ALLOWANCE_BYTES * NEARLY_FULL && (
            <> {formatBytes(Math.max(0, ATTACHMENT_ALLOWANCE_BYTES - usedBytes))} left: delete some to make room.</>
          )}
        </p>
        {attachments.length > 0 && (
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
        )}
      </div>

      {problem && (
        <p role="alert" className="text-sm text-red-700 dark:text-red-400">
          {problem}
        </p>
      )}

      {!loading && !problem && attachments.length === 0 && (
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
              attachment={attachment}
              detail={detailFor(attachment)}
              onDeleted={id => setAttachments(current => current.filter(item => item.id !== id))}
            />
          ))}
        </ul>
      )}
    </div>
  );
}
