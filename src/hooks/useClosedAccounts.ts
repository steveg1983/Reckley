import { useEffect, useState } from 'react';
import { dataPort } from '@data';
import type { Account } from '../types';

let asked: Promise<Account[]> | null = null;

/**
 * One question for everybody who appears together. A page has a dozen askers
 * (every list, note and total that walks history), and each used to send its
 * own. It is shared by one drawing of the page and no longer: whoever appears
 * later asks again, or an account closed in between would be missing.
 */
function askOnce(): Promise<Account[]> {
  if (asked === null) {
    asked = Promise.resolve().then(() => {
      asked = null;
      return dataPort.listClosedAccounts();
    });
  }
  return asked;
}

/**
 * The CLOSED accounts, which the app context leaves out. Empty until they are
 * read, and empty if they cannot be: every caller then has the open accounts
 * alone, which is an incomplete answer and never a page that will not draw.
 *
 * `wanted` is for a page that can tell it has no need of them: nothing is
 * asked until it is true.
 */
export function useClosedAccounts(wanted = true): Account[] {
  const [closed, setClosed] = useState<Account[]>([]);

  useEffect(() => {
    if (!wanted) return;
    let cancelled = false;
    askOnce()
      .then(list => { if (!cancelled) setClosed(list); })
      .catch(() => { /* the open accounts still answer; see above */ });
    return () => { cancelled = true; };
  }, [wanted]);

  return closed;
}
