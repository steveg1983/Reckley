import { useState, type ReactElement } from 'react';
import { currentDeviceIdentity } from '../services/local/deviceIdentity';
import { preferences } from '../services/preferencesService';
import { useShellInvoke } from './shellInvoke';

/** From the front, because the next ledger has none of this one's accounts. */
const startAgain = (): void => {
  window.location.hash = '';
  window.location.reload();
};

/**
 * Close this ledger and go back to the chooser.
 *
 * ⚠️ By a RELOAD, always. `@data` binds the application to one open file at
 * module scope, so a window that swapped files under a mounted page would write
 * one ledger's rows into another. Closing first is the same care: until the page
 * has gone, anything it still sends is refused, because no file is open.
 *
 * The settings wait half a second before they are written, so they are sent
 * first. Whether they landed does not decide anything here: a ledger that cannot
 * be written to can still be closed.
 */
export function SwitchLedger({ reload = startAgain }: { reload?: () => void }): ReactElement | null {
  const invoke = useShellInvoke();
  const [closing, setClosing] = useState(false);
  const [problem, setProblem] = useState('');
  if (invoke === null) return null;

  const close = async (): Promise<void> => {
    setClosing(true);
    setProblem('');
    try {
      await preferences.flush();
      await invoke('close_ledger', {});
      reload();
    } catch (error) {
      setProblem(error instanceof Error ? error.message : String(error));
      setClosing(false);
    }
  };

  return (
    <>
      <button
        type="button"
        disabled={closing}
        onClick={() => { void close(); }}
        className="px-4 py-2 rounded-lg border border-gray-300 dark:border-gray-600 text-body font-medium text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-gray-700/60 disabled:opacity-50"
      >
        {closing ? 'Closing…' : 'Open another ledger…'}
      </button>
      {problem !== '' && (
        <p role="alert" className="mt-2 text-body text-gray-900 dark:text-white">
          This ledger could not be closed: {problem}
        </p>
      )}
    </>
  );
}

/** The same button on Settings, beside the name of the file it is about. */
export function LedgerFileCard(): ReactElement {
  return (
    <div className="mb-6 rounded-lg border border-line dark:border-gray-700 bg-white dark:bg-gray-800 p-4">
      <h2 className="text-card font-semibold text-gray-900 dark:text-white">This ledger</h2>
      <p className="mt-1 mb-3 text-body text-gray-500 dark:text-gray-400 [overflow-wrap:anywhere]">
        {currentDeviceIdentity()?.path}
      </p>
      <SwitchLedger />
    </div>
  );
}
