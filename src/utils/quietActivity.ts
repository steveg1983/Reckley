/**
 * Writes the person is watching happen need no bell. Entering fifty holdings
 * in one go is a hundred new rows and balance changes, each announced to
 * somebody looking at the list that made them. While anything holds this open,
 * useActivityLogger takes note of what changed and says nothing.
 */
let holders = 0;

/** Holds the bell quiet until the function it returns is called. */
export function keepActivityQuiet(): () => void {
  holders += 1;
  let released = false;
  return () => {
    if (released) return;
    released = true;
    holders -= 1;
  };
}

export const isActivityQuiet = (): boolean => holders > 0;

/** Long enough for the last rows and balances written to reach the screen. */
const SETTLE_MS = 1000;

/** Runs something the person has just pressed a button for, with the bell quiet. */
export async function quietly<T>(work: () => Promise<T>): Promise<T> {
  const release = keepActivityQuiet();
  try {
    return await work();
  } finally {
    setTimeout(release, SETTLE_MS);
  }
}
