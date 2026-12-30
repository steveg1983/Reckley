/**
 * Microsoft Money import — the user-facing destructive "total migration" flow.
 *
 *   pick .mny → decrypt + transform in-browser → PREVIEW exactly what will
 *   import → download a safety backup + type DELETE → run (with progress).
 *
 * Parsing is entirely client-side (see mnyReader). The destructive execution is
 * handed to `onExecute`, which the page wires to the local or cloud path.
 */
import { useCallback, useRef, useState } from 'react';
import { XCircleIcon, UploadIcon, AlertCircleIcon, CheckCircleIcon, DownloadIcon, DatabaseIcon } from './icons';
import { readMnyExport, MnyReadError } from '../services/import/msMoney/mnyReader';
import { MnyDecryptError } from '../services/import/msMoney/mnyDecrypt';
import { transformMsMoneyExport, type MsMoneyImportResult } from '../services/import/msMoney/transform';
import type { ImportProgress } from '../services/import/msMoney/msMoneyImport';
import { createScopedLogger } from '../loggers/scopedLogger';
import { CHROME_HAS_ATTACHMENTS, CHROME_HAS_BANK_FEEDS } from '@chrome';
import { formatCount } from '../utils/localeFormat';
import { formatShortDate } from '../utils/dateFormatter';
import { formatCurrency } from '../utils/currency-decimal';
import { toDecimal } from '../utils/decimal';
import { FUTURE_ROWS_LEFT_OUT } from '../utils/futureDate';
import { TRANSFER_MATCH_WINDOW_DAYS } from '../utils/transferMatch';
import type { MsMoneyLeftOutRow } from '../services/import/msMoney/transform';

const logger = createScopedLogger('MsMoneyImport');
const CONFIRM_WORD = 'DELETE';

type Stage = 'pick' | 'reading' | 'preview' | 'importing' | 'done' | 'error';

interface Props {
  isOpen: boolean;
  onClose: () => void;
  /** Download a restorable backup of the CURRENT data; rejects when it could not be made. */
  onBackup: () => Promise<void>;
  /** Run the destructive import; resolves when the data is in place. */
  onExecute: (result: MsMoneyImportResult, onProgress: (p: ImportProgress) => void) => Promise<void>;
  /** Called after a successful import so the page can reload app data. */
  onImported: () => void;
}

export default function MsMoneyImportModal({ isOpen, onClose, onBackup, onExecute, onImported }: Props) {
  const [stage, setStage] = useState<Stage>('pick');
  const [fileName, setFileName] = useState('');
  const [result, setResult] = useState<MsMoneyImportResult | null>(null);
  const [error, setError] = useState('');
  const [confirmText, setConfirmText] = useState('');
  const [backedUp, setBackedUp] = useState(false);
  const [backingUp, setBackingUp] = useState(false);
  const [backupError, setBackupError] = useState('');
  const [progress, setProgress] = useState<ImportProgress | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const reset = useCallback(() => {
    setStage('pick'); setFileName(''); setResult(null); setError('');
    setConfirmText(''); setBackedUp(false); setBackupError(''); setProgress(null);
  }, []);

  const handleClose = useCallback(() => {
    if (stage === 'importing') return; // never interrupt a destructive write
    reset();
    onClose();
  }, [stage, reset, onClose]);

  const handleFile = useCallback(async (file: File) => {
    setFileName(file.name);
    setStage('reading');
    setError('');
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const exported = readMnyExport(bytes);
      const transformed = transformMsMoneyExport(exported, new Date().toISOString());
      setResult(transformed);
      setStage('preview');
    } catch (err) {
      logger.error('Failed to read .mny file', err);
      const msg = err instanceof MnyDecryptError || err instanceof MnyReadError
        ? err.message
        : 'Could not read this file. Please choose a valid Microsoft Money (.mny) file.';
      setError(msg);
      setStage('error');
    }
  }, []);

  const onInputChange = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) void handleFile(file);
  }, [handleFile]);

  // The import stays shut until a backup has actually been made: this is the
  // only way back from what follows.
  const handleBackup = useCallback(async () => {
    setBackingUp(true);
    setBackupError('');
    try {
      await onBackup();
      setBackedUp(true);
    } catch (err) {
      logger.error('Backup before the MS Money import failed', err);
      setBackupError(err instanceof Error ? err.message : 'The backup could not be made.');
    } finally {
      setBackingUp(false);
    }
  }, [onBackup]);

  const runImport = useCallback(async () => {
    if (!result) return;
    setStage('importing');
    setProgress({ phase: 'wiping', fraction: 0, message: 'Starting…' });
    try {
      await onExecute(result, setProgress);
      setStage('done');
      onImported();
    } catch (err) {
      logger.error('MS Money import failed', err);
      setError(err instanceof Error ? err.message : 'The import failed. Your backup file is safe.');
      setStage('error');
    }
  }, [result, onExecute, onImported]);

  if (!isOpen) return null;

  const s = result?.summary;
  const confirmReady = confirmText.trim().toUpperCase() === CONFIRM_WORD && backedUp;

  return (
    <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50 p-4">
      <div className="bg-white dark:bg-gray-800 rounded-2xl max-w-2xl w-full max-h-[90vh] overflow-hidden flex flex-col">
        <div className="p-6 border-b border-gray-200 dark:border-gray-700 flex justify-between items-center">
          <div className="flex items-center gap-3">
            {/* Neutral — the header's own text colour (Design, 24 Aug §3).
                A blue non-link glyph is the same disqualification as the
                register chip: blue means "this is a link" everywhere else,
                and an icon beside a title is neither a link nor a signal. */}
            <DatabaseIcon size={22} className="text-gray-900 dark:text-white" />
            <h2 className="text-xl font-bold text-gray-900 dark:text-white">Import from Microsoft Money</h2>
          </div>
          <button onClick={handleClose} disabled={stage === 'importing'}
            className="text-gray-400 hover:text-gray-600 dark:hover:text-gray-300 disabled:opacity-40"
            aria-label="Close">
            <XCircleIcon size={24} />
          </button>
        </div>

        <div className="p-6 overflow-y-auto">
          {/* ── Pick ─────────────────────────────────────────────── */}
          {stage === 'pick' && (
            <div className="text-center py-6">
              <p className="text-gray-600 dark:text-gray-400 mb-6 max-w-md mx-auto">
                Import your complete Microsoft Money history — every account, transaction,
                category and transfer. Your <code>.mny</code> file is read entirely in your
                browser; nothing is uploaded until you confirm.
              </p>
              <input ref={inputRef} type="file" accept=".mny" onChange={onInputChange} className="hidden" />
              <button onClick={() => inputRef.current?.click()}
                className="px-5 py-3 bg-primary-action text-on-primary-action rounded-lg hover:bg-primary-action-hover transition-colors inline-flex items-center gap-2 font-medium">
                <UploadIcon size={20} />
                Choose Microsoft Money file
              </button>
            </div>
          )}

          {/* ── Reading ──────────────────────────────────────────── */}
          {stage === 'reading' && (
            <div className="text-center py-10">
              {/* A spinner is motion, not a signal — neutral: line-strong on
                  light, the focus-family slate on dark (Design ruling, 23 Aug
                  §8). */}
              <div className="inline-block h-8 w-8 border-2 border-line-strong dark:border-[#94a3b8] border-t-transparent rounded-full animate-spin mb-4" />
              <p className="text-gray-600 dark:text-gray-400">Reading {fileName}…</p>
            </div>
          )}

          {/* ── Preview + gate ───────────────────────────────────── */}
          {stage === 'preview' && s && (
            <div className="space-y-5">
              <div>
                <p className="text-sm text-gray-500 dark:text-gray-400 mb-2">
                  Read <span className="font-medium text-gray-700 dark:text-gray-300">{fileName}</span> — here's what will be imported:
                </p>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                  <Stat label="Accounts" value={`${s.accounts.total}`} sub={`${s.accounts.open} open · ${s.accounts.closed} closed`} />
                  <Stat label="Transactions" value={formatCount(s.transactions.imported)} sub={`${formatCount(s.transactions.transfers)} transfers`} />
                  <Stat label="Categories" value={`${s.categories.subs + s.categories.details}`} sub={`${s.categories.subs} groups`} />
                  <Stat label="Split transactions" value={`${s.transactions.splitTransactions}`} sub={`${s.transactions.splitLines} lines`} />
                  <Stat label="Standalone" value={formatCount(s.transactions.standalone)} />
                  {s.accounts.investmentCashPairs > 0 && (
                    <Stat
                      label="Investment cash pairs"
                      value={`${s.accounts.investmentCashPairs}`}
                      sub="cash accounts nested inside their investment account"
                    />
                  )}
                </div>
              </div>

              {s.simplifications.length > 0 && (
                <details className="text-sm">
                  <summary className="cursor-pointer text-gray-600 dark:text-gray-400 font-medium">
                    {s.simplifications.length} note{s.simplifications.length > 1 ? 's' : ''} about how a few edge cases were handled
                  </summary>
                  <ul className="list-disc list-inside mt-2 space-y-1 text-gray-500 dark:text-gray-400">
                    {s.simplifications.map((line, i) => <li key={i}>{line}</li>)}
                  </ul>
                </details>
              )}

              <LeftOutAfterToday rows={s.leftOutAfterToday} />

              {/* Danger gate */}
              <div className="rounded-xl border border-red-200 dark:border-red-800 bg-red-50 dark:bg-red-900/20 p-4 space-y-3">
                <div className="flex items-start gap-2">
                  <AlertCircleIcon size={20} className="text-red-600 dark:text-red-400 mt-0.5 shrink-0" />
                  <p className="text-sm text-red-800 dark:text-red-200">
                    This is a <strong>total migration</strong>. It will <strong>permanently delete all of your current
                    data</strong> (accounts, transactions, budgets, goals) and replace it with the Microsoft Money import.
                    The backup below is the only way back.
                    {/* The sync makes an account for a bank account it cannot
                        match to one here, and this import leaves none to match. */}
                    {CHROME_HAS_BANK_FEEDS && ' Banks you have connected stay connected, and the next refresh can add their accounts again beside the imported ones: disconnect them first if you do not want that.'}
                    {CHROME_HAS_ATTACHMENTS && ' Files attached to transactions are deleted too, and a backup file holds none of them.'}
                  </p>
                </div>
                <button onClick={() => { void handleBackup(); }} disabled={backingUp}
                  className={`w-full px-4 py-2 rounded-lg border text-sm font-medium inline-flex items-center justify-center gap-2 transition-colors ${
                    backedUp
                      ? 'border-green-300 dark:border-green-700 text-green-700 dark:text-green-300 bg-green-50 dark:bg-green-900/20'
                      : 'border-gray-300 dark:border-gray-600 text-gray-700 dark:text-gray-200 hover:bg-white dark:hover:bg-gray-800'
                  }`}>
                  {backedUp ? <><CheckCircleIcon size={16} /> Backup downloaded</> : <><DownloadIcon size={16} /> {backingUp ? 'Making the backup…' : 'Download a backup of my current data first'}</>}
                </button>
                {backupError && (
                  <p role="alert" className="text-sm text-red-700 dark:text-red-300">
                    No backup was downloaded, so the import stays off. {backupError}
                  </p>
                )}
                <div>
                  <label className="block text-sm text-gray-700 dark:text-gray-300 mb-1">
                    Type <span className="font-mono font-bold">{CONFIRM_WORD}</span> to confirm
                  </label>
                  <input value={confirmText} onChange={e => setConfirmText(e.target.value)}
                    placeholder={CONFIRM_WORD}
                    className="w-full px-3 py-2 rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-900 text-gray-900 dark:text-white"/>
                  {!backedUp && (
                    <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">Download a backup to enable the import.</p>
                  )}
                </div>
              </div>

              <div className="flex gap-3">
                <button onClick={handleClose}
                  className="flex-1 justify-center px-4 py-2 border border-gray-300 dark:border-gray-600 text-gray-700 dark:text-gray-300 rounded-lg hover:bg-gray-50 dark:hover:bg-gray-700">
                  Cancel
                </button>
                <button onClick={runImport} disabled={!confirmReady}
                  className="flex-1 justify-center px-4 py-2 bg-red-700 text-white rounded-lg hover:bg-red-800 disabled:opacity-40 disabled:cursor-not-allowed font-medium">
                  Delete everything &amp; import
                </button>
              </div>
            </div>
          )}

          {/* ── Importing ────────────────────────────────────────── */}
          {stage === 'importing' && progress && (
            <div className="py-8">
              <p className="text-center text-gray-700 dark:text-gray-300 mb-4">{progress.message}</p>
              <div className="h-2 rounded-full bg-gray-200 dark:bg-gray-700 overflow-hidden">
                <div className="h-full bg-navy-400 dark:bg-primary-action transition-[width] duration-300"
                  style={{ width: `${Math.round(progress.fraction * 100)}%` }} />
              </div>
              <p className="text-center text-xs text-gray-500 dark:text-gray-400 mt-3">
                Please keep this window open until the import finishes.
              </p>
            </div>
          )}

          {/* ── Done ─────────────────────────────────────────────── */}
          {stage === 'done' && s && (
            <div className="text-center py-8">
              <CheckCircleIcon size={40} className="text-green-600 dark:text-green-400 mx-auto mb-3" />
              <h3 className="text-lg font-semibold text-gray-900 dark:text-white mb-1">Import complete</h3>
              <p className="text-gray-600 dark:text-gray-400 mb-6">
                {s.accounts.total} accounts and {formatCount(s.transactions.imported)} transactions are now in Reckley.
              </p>
              <div className="text-left mb-6">
                <LeftOutAfterToday rows={s.leftOutAfterToday} />
              </div>
              <button onClick={handleClose}
                className="px-5 py-2 bg-primary-action text-on-primary-action rounded-lg hover:bg-primary-action-hover font-medium">
                Done
              </button>
            </div>
          )}

          {/* ── Error ────────────────────────────────────────────── */}
          {stage === 'error' && (
            <div className="text-center py-8">
              <AlertCircleIcon size={40} className="text-red-600 dark:text-red-400 mx-auto mb-3" />
              <h3 className="text-lg font-semibold text-gray-900 dark:text-white mb-1">Something went wrong</h3>
              <p className="text-gray-600 dark:text-gray-400 mb-6 max-w-md mx-auto">{error}</p>
              <div className="flex gap-3 justify-center">
                <button onClick={handleClose}
                  className="px-4 py-2 border border-gray-300 dark:border-gray-600 text-gray-700 dark:text-gray-300 rounded-lg hover:bg-gray-50 dark:hover:bg-gray-700">
                  Close
                </button>
                <button onClick={reset}
                  className="px-4 py-2 bg-primary-action text-on-primary-action rounded-lg hover:bg-primary-action-hover">
                  Try another file
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

/**
 * The rows left out for being dated after today (owner, 1-2 Dec 2026), on
 * their own and never folded into the notes above: shown before the import,
 * so nobody confirms a migration without knowing, and again when it is done.
 * A row marked "joined" has a date that has come, but is half of a trade
 * whose other half has not; a trade goes whole. A row whose OTHER side of a
 * transfer has happened says where that side went: it was imported, as a
 * transfer with no other side yet (owner, 2 Dec 2026: "keep the past side").
 */
function LeftOutAfterToday({ rows }: { rows: readonly MsMoneyLeftOutRow[] }) {
  if (rows.length === 0) return null;
  return (
    <section aria-label="Left out: dated after today" className="rounded-xl border border-yellow-200 dark:border-yellow-800 bg-yellow-50 dark:bg-yellow-900/20 p-4 text-sm">
      <p className="font-semibold text-yellow-900 dark:text-yellow-300">
        {rows.length === 1
          ? '1 transaction is dated after today'
          : `${formatCount(rows.length)} transactions are dated after today`}
      </p>
      <p className="mt-1 text-yellow-800 dark:text-yellow-200">{FUTURE_ROWS_LEFT_OUT}</p>
      <ul className="mt-2 space-y-1 text-gray-700 dark:text-gray-300">
        {rows.map((row, i) => (
          <li key={i}>
            {formatShortDate(row.date)} · {row.account} · {row.payee} · {formatCurrency(toDecimal(row.amount), row.currency)}
            {row.reason === 'joined' ? ' (half of a trade whose other half is dated after today)' : ''}
            {row.otherSideImportedIn !== undefined
              ? ` (its other side was imported into ${row.otherSideImportedIn}, as a transfer with no other side yet)`
              : ''}
          </li>
        ))}
      </ul>
      {/* Only what the app really does: Transfer Links counts the kept side,
          and the editor's match-or-create offers it as the match once this
          side is in the register and filed under its To/From (within
          TRANSFER_MATCH_WINDOW_DAYS, utils/transferMatch). */}
      {rows.some(row => row.otherSideImportedIn !== undefined) && (
        <p className="mt-2 text-yellow-800 dark:text-yellow-200">
          When that money has moved and this side is in your register, file it under the other
          account&rsquo;s To/From category: the app offers the imported side as its match, if the two
          are no more than {TRANSFER_MATCH_WINDOW_DAYS} days apart.
        </p>
      )}
    </section>
  );
}

function Stat({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="rounded-xl border border-gray-100 dark:border-gray-700 bg-gray-50 dark:bg-gray-800/50 p-3">
      <p className="text-xs uppercase tracking-wider text-gray-500 dark:text-gray-400 font-medium">{label}</p>
      <p className="text-xl font-bold text-gray-900 dark:text-white mt-0.5">{value}</p>
      {sub && <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">{sub}</p>}
    </div>
  );
}
