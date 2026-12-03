import { useMemo } from 'react';
import { useBankConnectionSnapshot } from '@service';
import type { PendingAtBank } from '../services/banking/pendingAtBank';

/** The one field this reads off a connection. */
interface PendingSource {
  pendingAtBank?: Record<string, PendingAtBank>;
}

/**
 * What the bank says is pending on one account, read off connections already
 * held, or null. The hook below asks it for one account; the Dashboard's
 * forecast warning asks it for each account with a warning line, so the two
 * cannot read the bank differently.
 */
export function pendingAtBankOf(
  connections: readonly PendingSource[],
  accountId: string | null | undefined
): PendingAtBank | null {
  if (!accountId) return null;
  for (const connection of connections) {
    const pending = connection.pendingAtBank?.[accountId];
    if (pending && pending.items.length > 0) return pending;
  }
  return null;
}

/**
 * What the bank says is pending on one account, or null.
 *
 * Read off the bank connections the session already holds (the `@service`
 * seam's passive snapshot — never a fetch), so the register and the reconcile
 * screen can both ask without either mounting the syncing hook. A device
 * edition's snapshot is empty, so this is null there: a local file has no bank
 * feed and nothing pending.
 */
export function usePendingAtBank(accountId: string | null | undefined): PendingAtBank | null {
  const connections = useBankConnectionSnapshot();
  return useMemo(() => pendingAtBankOf(connections, accountId), [connections, accountId]);
}
