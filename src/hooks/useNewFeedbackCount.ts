import { useEffect, useState } from 'react';
import { askNewFeedback, INBOX_CHANGED_EVENT } from '../services/feedbackInboxService';

/**
 * How many feedback messages the owner has not opened: a number for the
 * owner, and `null` for everybody else and until the server has answered.
 *
 * WHEN IT ASKS. Once when the app frame mounts; again whenever the window
 * comes back into view (which is what tapping the phone's notification
 * does); every five minutes while it stays in view; and when the inbox page
 * says it changed a message. A frame that mounts before the sign-in has
 * finished is told there is no session yet, so it asks again shortly, a few
 * times, and then leaves it to the next return to the window.
 *
 * WHEN IT STOPS. The first time the server says this account is not the
 * owner, for the life of the page. Every account but one gets that answer,
 * and none of them should go on asking.
 */

const SESSION_RETRIES_MS = [1_000, 2_000, 4_000, 8_000];
const WHILE_IN_VIEW_MS = 5 * 60_000;

export function useNewFeedbackCount(): number | null {
  const [fresh, setFresh] = useState<number | null>(null);

  useEffect(() => {
    let live = true;
    let stopped = false;
    let retry = 0;
    let retryTimer: ReturnType<typeof setTimeout> | null = null;

    const ask = async (): Promise<void> => {
      if (stopped) return;
      const answer = await askNewFeedback();
      if (!live || stopped) return;
      if (answer.is === 'owner') {
        setFresh(answer.fresh);
      } else if (answer.is === 'not-owner') {
        stopped = true;
        setFresh(null);
      } else if (answer.is === 'no-session' && retry < SESSION_RETRIES_MS.length) {
        retryTimer = setTimeout(() => void ask(), SESSION_RETRIES_MS[retry]);
        retry += 1;
      }
      // A failed question leaves the last known count standing.
    };

    const whenSeen = (): void => {
      if (document.visibilityState === 'visible') void ask();
    };
    const whenChanged = (): void => void ask();

    void ask();
    document.addEventListener('visibilitychange', whenSeen);
    window.addEventListener(INBOX_CHANGED_EVENT, whenChanged);
    const interval = setInterval(whenSeen, WHILE_IN_VIEW_MS);

    return () => {
      live = false;
      if (retryTimer !== null) clearTimeout(retryTimer);
      clearInterval(interval);
      document.removeEventListener('visibilitychange', whenSeen);
      window.removeEventListener(INBOX_CHANGED_EVENT, whenChanged);
    };
  }, []);

  return fresh;
}
